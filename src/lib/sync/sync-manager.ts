import {
  db,
  type OutboxMutation,
  type SyncTask,
  type SyncCourse,
  type SyncNote,
  type SyncRoutine,
  type SyncEvent,
  type SyncAttendanceRecord,
  type SyncClassSchedule,
  type SyncAssessment,
} from "./db";

const DELTA_CURSOR_KEY = "lastDeltaCursor";

// ─── Sync Manager ──────────────────────────────────────────
// Orchestrates local-first data flow: Dexie ↔ API ↔ Supabase Realtime.

type SyncableTable = "tasks" | "courses" | "notes" | "routines" | "events" | "attendance" | "classSchedules" | "assessments";

const SNAKE_TO_CAMEL_FIELDS: Record<SyncableTable, Record<string, string>> = {
  events: {
    user_id: "userId",
    date_time: "dateTime",
    end_time: "endTime",
    event_type: "eventType",
    is_travel: "isTravel",
    recurrence_rule: "recurrenceRule",
    recurrence_end: "recurrenceEnd",
    parent_event_id: "parentEventId",
    created_at: "createdAt",
    updated_at: "updatedAt",
  },
  tasks: {
    user_id: "userId",
    profile_id: "profileId",
    share_with_partner: "shareWithPartner",
    scheduled_start: "scheduledStart",
    scheduled_end: "scheduledEnd",
    due_date: "dueDate",
    course_id: "courseId",
    project_id: "projectId",
    domain_id: "domainId",
    completed_at: "completedAt",
    estimated_duration: "estimatedDuration",
    sort_priority: "sortPriority",
    created_at: "createdAt",
    updated_at: "updatedAt",
  },
  courses: {
    semester_id: "semesterId",
    target_grade: "targetGrade",
    attendance_mode: "attendanceMode",
    manual_present: "manualPresent",
    manual_total_classes: "manualTotalClasses",
    created_at: "createdAt",
    updated_at: "updatedAt",
  },
  notes: {
    user_id: "userId",
    source_type: "sourceType",
    source_link: "sourceLink",
    course_id: "courseId",
    task_id: "taskId",
    project_id: "projectId",
    is_document_library_entry: "isDocumentLibraryEntry",
    folder_id: "folderId",
    document_type: "documentType",
    s3_key: "s3Key",
    s3_url: "s3Url",
    file_size: "fileSize",
    file_name: "fileName",
    mime_type: "mimeType",
    page_count: "pageCount",
    thumbnail_url: "thumbnailUrl",
    original_url: "originalUrl",
    embed_html: "embedHtml",
    extracted_text: "extractedText",
    last_viewed_at: "lastViewedAt",
    view_count: "viewCount",
    is_pinned: "isPinned",
    is_favorite: "isFavorite",
    last_reviewed_at: "lastReviewedAt",
    review_count: "reviewCount",
    created_at: "createdAt",
    updated_at: "updatedAt",
  },
  routines: {
    user_id: "userId",
    profile_id: "profileId",
    target_value: "targetValue",
    share_with_partner: "shareWithPartner",
    time_of_day: "timeOfDay",
    specific_time: "specificTime",
    streak_goal: "streakGoal",
    active_days: "activeDays",
    flow_trigger: "flowTrigger",
    created_at: "createdAt",
    updated_at: "updatedAt",
  },
  attendance: {
    course_id: "courseId",
  },
  classSchedules: {
    course_id: "courseId",
    day_of_week: "dayOfWeek",
    start_time: "startTime",
    end_time: "endTime",
    effective_start_date: "effectiveStartDate",
    effective_end_date: "effectiveEndDate",
  },
  assessments: {
    course_id: "courseId",
    component_type: "componentType",
    max_marks: "maxMarks",
    obtained_marks: "obtainedMarks",
  },
};

const PRESERVED_DENORMALIZED_FIELDS: Partial<Record<SyncableTable, string[]>> = {
  tasks: ["courseName", "courseColor", "projectName", "projectColor"],
  notes: ["courseName", "courseColor", "folderName", "folderType", "folderColor"],
  classSchedules: ["courseName", "courseCode", "courseColor"],
  assessments: ["courseName", "courseColor"],
};

/**
 * Normalizes a Supabase Realtime (snake_case) or API record into the camelCase
 * Dexie schema, preserving denormalized join fields from any existing local row.
 */
export function normalizeSyncRecord(
  table: SyncableTable,
  record: Record<string, unknown>,
  existing?: Record<string, unknown> | null
): Record<string, unknown> {
  const map = SNAKE_TO_CAMEL_FIELDS[table];
  const out: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(record)) {
    const mappedKey = map[key] ?? key;
    if (!(mappedKey in out) || value !== undefined) {
      out[mappedKey] = value;
    }
  }

  for (const field of PRESERVED_DENORMALIZED_FIELDS[table] ?? []) {
    if (out[field] === undefined && existing && existing[field] !== undefined) {
      out[field] = existing[field];
    }
  }

  return out;
}

/**
 * Checks whether a local entity has unpushed modifications or is in a pending sync state.
 * Real schema dirty markers:
 * - dirty === 1: row was created or updated locally while offline/unsaved
 * - _deleted === 1: row was marked for deletion locally while offline/unsaved
 * - pendingQueueIds: row ID is referenced in an active mutation queue
 */
export function isEntityDirty(
  entity: { id?: string; dirty?: number | boolean; _deleted?: number | boolean } | null | undefined,
  pendingQueueIds?: Set<string>
): boolean {
  if (!entity) return false;
  if (entity.dirty === 1 || entity.dirty === true) return true;
  if (entity._deleted === 1 || entity._deleted === true) return true;
  if (pendingQueueIds && entity.id && pendingQueueIds.has(entity.id)) return true;
  return false;
}

export interface SyncStatusSnapshot {
  isSyncing: boolean;
  dirtyCount: number;
  lastSuccessAt: string | null;
  lastError: string | null;
  retryAttempt: number;
}

const SYNCABLE_TABLES: SyncableTable[] = [
  "tasks",
  "courses",
  "notes",
  "routines",
  "events",
  "classSchedules",
  "assessments",
];

class SyncManager {
  private _isSeeding = false;
  private _isPushing = false;
  private _realtimeUnsubscribe: (() => void) | null = null;
  private _dirtyCount = 0;
  private _lastSuccessAt: string | null = null;
  private _lastError: string | null = null;
  private _retryAttempt = 0;
  private _retryTimer: ReturnType<typeof setTimeout> | null = null;
  private _listeners = new Set<() => void>();
  private _snapshot: SyncStatusSnapshot = {
    isSyncing: false,
    dirtyCount: 0,
    lastSuccessAt: null,
    lastError: null,
    retryAttempt: 0,
  };

  private emit() {
    this._snapshot = {
      isSyncing: this._isPushing || this._isSeeding,
      dirtyCount: this._dirtyCount,
      lastSuccessAt: this._lastSuccessAt,
      lastError: this._lastError,
      retryAttempt: this._retryAttempt,
    };
    for (const l of this._listeners) l();
  }

  subscribe(listener: () => void): () => void {
    this._listeners.add(listener);
    return () => this._listeners.delete(listener);
  }

  getSnapshot(): SyncStatusSnapshot {
    return this._snapshot;
  }

  private _flushTimer: ReturnType<typeof setTimeout> | null = null;

  scheduleOutboxFlush(delayMs = 150): void {
    if (typeof window === "undefined" || !navigator.onLine) return;
    if (this._flushTimer) clearTimeout(this._flushTimer);
    this._flushTimer = setTimeout(() => {
      this._flushTimer = null;
      void this.pushDirtyRows();
    }, delayMs);
  }

  async refreshDirtyCount(): Promise<number> {
    let total = 0;
    for (const tableName of SYNCABLE_TABLES) {
      try {
        total += await db[tableName].where("dirty").equals(1).count();
      } catch {
        // Ignore in mocked/partial DB environments
      }
    }
    try {
      if ("outbox" in db && typeof db.outbox?.where === "function") {
        const extraOutbox = await db.outbox
          .filter((row) => row.table === "routineCompletions" && row.status !== "syncing")
          .count();
        total += extraOutbox;
      }
    } catch {
      // Ignore in mocked DB environments
    }
    this._dirtyCount = total;
    this.emit();
    return total;
  }

  get isSeeding() {
    return this._isSeeding;
  }

  get isPushing() {
    return this._isPushing;
  }

  // ─── Seed: Pull from API → Dexie preserving dirty/unsynced rows ──

  async seedAll(): Promise<void> {
    if (this._isSeeding) return;
    this._isSeeding = true;

    try {
      const response = await fetch("/api/sync/seed", { credentials: "include" });
      if (response.status === 401) {
        return;
      }
      if (!response.ok) throw new Error(`Seed failed: ${response.status}`);

      const data = await response.json();

      // Collect pending mutations in syncQueue if defined
      const pendingQueueIds = new Set<string>();
      try {
        if ("syncQueue" in db && typeof (db as any).syncQueue?.toArray === "function") {
          const queueItems = await (db as any).syncQueue.toArray();
          for (const item of queueItems) {
            if (item.entityId) pendingQueueIds.add(item.entityId);
            if (item.id) pendingQueueIds.add(item.id);
          }
        }
      } catch {
        // Ignore if syncQueue table is not defined
      }

      // Seed tables while preserving dirty / unsynced rows
      await this.seedTable("tasks", data.tasks, pendingQueueIds);
      await this.seedTable("courses", data.courses, pendingQueueIds);
      await this.seedTable("notes", data.notes, pendingQueueIds);
      await this.seedTable("routines", data.routines, pendingQueueIds);
      await this.seedTable("events", data.events, pendingQueueIds);

      // Handle routineCompletions preserving dirty/pending
      const localCompletions = await db.routineCompletions.toArray();
      const dirtyCompletions = localCompletions.filter((r) => isEntityDirty(r, pendingQueueIds));
      const dirtyCompletionIds = new Set(dirtyCompletions.map((r: any) => r.id));
      const cleanCompletionIds = localCompletions
        .filter((r: any) => !dirtyCompletionIds.has(r.id))
        .map((r: any) => r.id);
      if (cleanCompletionIds.length > 0) {
        await db.routineCompletions.bulkDelete(cleanCompletionIds);
      }
      if (data.routineCompletions?.length) {
        const completionsToInsert = data.routineCompletions.filter(
          (rc: any) => !dirtyCompletionIds.has(rc.id)
        );
        if (completionsToInsert.length > 0) {
          await db.routineCompletions.bulkPut(completionsToInsert);
        }
      }

      // Extended tables
      await this.seedTable("attendance", data.attendance, pendingQueueIds);
      await this.seedTable("classSchedules", data.classSchedules, pendingQueueIds);
      await this.seedTable("assessments", data.assessments, pendingQueueIds);

      // Phase 4 read-model tables (seed replace)
      await this.syncReadModels(data, true);

      // Save delta cursor if server returned one
      const cursor = data.serverCursor || data.fetchedAt;
      if (cursor) {
        await this.setDeltaCursor(cursor);
      }
    } catch (error) {
      console.error("[SyncManager] Seed failed:", error);
      throw error;
    } finally {
      this._isSeeding = false;
    }
  }

  private async seedTable<T extends { id: string }>(
    tableName: SyncableTable,
    serverRows: T[] | undefined,
    pendingQueueIds: Set<string>
  ): Promise<void> {
    const table = db[tableName];
    const localRows = await table.toArray();
    const dirtyRows = localRows.filter((r) => isEntityDirty(r, pendingQueueIds));
    const dirtyIds = new Set(dirtyRows.map((r: any) => r.id));

    // Clear only clean, non-dirty rows
    const cleanIds = localRows.filter((r: any) => !dirtyIds.has(r.id)).map((r: any) => r.id);
    if (cleanIds.length > 0) {
      await (table as any).bulkDelete(cleanIds);
    }

    // Upsert seed data for rows that are NOT locally dirty/unsynced
    if (serverRows?.length) {
      const rowsToInsert = serverRows
        .filter((row) => !dirtyIds.has(row.id))
        .map((row) => ({ ...row, dirty: 0, _deleted: 0 } as any));
      if (rowsToInsert.length > 0) {
        await (table as any).bulkPut(rowsToInsert);
      }
    }
  }

  // ─── Push: Sweep dirty rows and retry API writes ───────────

  async pushDirtyRows(): Promise<void> {
    if (this._isPushing || (typeof navigator !== "undefined" && !navigator.onLine)) return;
    if (this._retryTimer) {
      clearTimeout(this._retryTimer);
      this._retryTimer = null;
    }
    this._isPushing = true;
    this.emit();

    const errors: string[] = [];
    const collect = (label: string, fn: () => Promise<void>) =>
      fn().catch((err) => {
        const msg = err instanceof Error ? err.message : "Sync write failed";
        errors.push(`${label}: ${msg}`);
      });

    try {
      await collect("outbox", () => this.flushOutbox());
      await Promise.all([
        collect("tasks", () => this.pushDirtyTasks()),
        collect("courses", () => this.pushDirtyCourses()),
        collect("notes", () => this.pushDirtyNotes()),
        collect("routines", () => this.pushDirtyRoutines()),
        collect("events", () => this.pushDirtyEvents()),
        collect("classSchedules", () => this.pushDirtyClassSchedules()),
        collect("assessments", () => this.pushDirtyAssessments()),
      ]);

      await this.refreshDirtyCount();

      if (errors.length > 0) {
        this._lastError = errors[0];
        const delayMs = Math.min(60_000, 2000 * Math.pow(2, this._retryAttempt));
        this._retryAttempt += 1;
        this._retryTimer = setTimeout(() => {
          void this.pushDirtyRows();
        }, delayMs);
      } else {
        this._lastError = null;
        this._retryAttempt = 0;
        this._lastSuccessAt = new Date().toISOString();
      }
    } finally {
      this._isPushing = false;
      this.emit();
    }
  }

  private async flushOutbox(): Promise<void> {
    if (!("outbox" in db) || typeof db.outbox?.orderBy !== "function") return;
    const allItems: OutboxMutation[] = await db.outbox
      .orderBy("createdAt")
      .toArray()
      .catch(() => []);
    const pending = allItems.filter((item) => item.status !== "syncing");
    if (pending.length === 0) return;

    const batch = pending.slice(0, 100);
    const res = await fetch("/api/sync/push", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mutations: batch.map((m) => ({
          clientMutationId: m.clientMutationId,
          table: m.table,
          op: m.op,
          recordId: m.recordId,
          payload: m.payload,
        })),
      }),
    });

    if (!res.ok) {
      await Promise.all(
        batch
          .filter((m) => m.id !== undefined)
          .map((m) =>
            db.outbox.update(m.id!, {
              status: "failed",
              retryCount: m.retryCount + 1,
              lastError: `API push failed: ${res.status}`,
            })
          )
      );
      throw new Error(`API push failed: ${res.status}`);
    }

    const body = (await res.json()) as {
      results?: Array<{
        clientMutationId: string;
        ok: boolean;
        recordId: string;
        updatedAt?: string;
        error?: string;
      }>;
    };
    const resultById = new Map(
      (body.results ?? []).map((r) => [r.clientMutationId, r])
    );

    const idsToDelete: number[] = [];
    let firstFailure: string | null = null;

    for (const mut of batch) {
      const outcome = resultById.get(mut.clientMutationId);
      if (outcome?.ok) {
        if (mut.id !== undefined) idsToDelete.push(mut.id);
        // Clear dirty state on corresponding local Dexie entity
        const dexieTable = (db as unknown as Record<string, unknown>)[mut.table] as
          | { update?: (id: string, data: Record<string, unknown>) => Promise<unknown>; delete?: (id: string) => Promise<unknown> }
          | undefined;
        if (dexieTable) {
          if (mut.op === "delete" && typeof dexieTable.delete === "function") {
            await dexieTable.delete(mut.recordId).catch(() => {});
          } else if (mut.op === "upsert" && typeof dexieTable.update === "function") {
            await dexieTable
              .update(mut.recordId, {
                dirty: 0,
                ...(outcome.updatedAt ? { updatedAt: outcome.updatedAt } : {}),
              })
              .catch(() => {});
          }
        }
      } else {
        const msg = outcome?.error || "Mutation rejected by server";
        if (!firstFailure) firstFailure = msg;
        if (mut.id !== undefined) {
          await db.outbox.update(mut.id, {
            status: "failed",
            retryCount: mut.retryCount + 1,
            lastError: msg,
          });
        }
      }
    }

    if (idsToDelete.length > 0) {
      await db.outbox.bulkDelete(idsToDelete).catch(() => {});
    }
    if (firstFailure) {
      throw new Error(firstFailure);
    }
  }

  private async pushDirtyTasks(): Promise<void> {
    const dirtyTasks = await db.tasks.where("dirty").equals(1).toArray();
    let firstErr: unknown = null;
    for (const task of dirtyTasks) {
      try {
        if (task._deleted) {
          await this.apiDelete("tasks", task.id);
          await db.tasks.delete(task.id);
        } else {
          const serverTask = await this.apiWrite("tasks", task);
          await db.tasks.update(task.id, {
            dirty: 0,
            updatedAt: serverTask.updatedAt,
          });
        }
      } catch (err) {
        if (!firstErr) firstErr = err;
      }
    }
    if (firstErr) throw firstErr;
  }

  private async pushDirtyCourses(): Promise<void> {
    const dirty = await db.courses.where("dirty").equals(1).toArray();
    for (const item of dirty) {
      try {
        if (item._deleted) {
          await this.apiDelete("courses", item.id);
          await db.courses.delete(item.id);
        } else {
          const serverItem = await this.apiWrite("courses", item);
          await db.courses.update(item.id, {
            dirty: 0,
            updatedAt: serverItem.updatedAt,
          });
        }
      } catch {
        // Will retry
      }
    }
  }

  private async pushDirtyNotes(): Promise<void> {
    const dirty = await db.notes.where("dirty").equals(1).toArray();
    for (const item of dirty) {
      try {
        if (item._deleted) {
          await this.apiDelete("notes", item.id);
          await db.notes.delete(item.id);
        } else {
          const serverItem = await this.apiWrite("notes", item);
          await db.notes.update(item.id, {
            dirty: 0,
            updatedAt: serverItem.updatedAt,
          });
        }
      } catch {
        // Will retry
      }
    }
  }

  private async pushDirtyRoutines(): Promise<void> {
    const dirty = await db.routines.where("dirty").equals(1).toArray();
    for (const item of dirty) {
      try {
        if (item._deleted) {
          await this.apiDelete("routines", item.id);
          await db.routines.delete(item.id);
        } else {
          const serverItem = await this.apiWrite("routines", item);
          await db.routines.update(item.id, {
            dirty: 0,
            updatedAt: serverItem.updatedAt,
          });
        }
      } catch {
        // Will retry
      }
    }
  }

  private async pushDirtyEvents(): Promise<void> {
    const dirty = await db.events.where("dirty").equals(1).toArray();
    for (const item of dirty) {
      try {
        if (item._deleted) {
          await this.apiDelete("events", item.id);
          await db.events.delete(item.id);
        } else {
          const serverItem = await this.apiWrite("events", item);
          await db.events.update(item.id, {
            dirty: 0,
            updatedAt: serverItem.updatedAt,
          });
        }
      } catch {
        // Will retry
      }
    }
  }

  private async pushDirtyAttendance(): Promise<void> {
    const dirty = await db.attendance.where("dirty").equals(1).toArray();
    for (const item of dirty) {
      try {
        if (item._deleted) {
          await this.apiDelete("attendance", item.id);
          await db.attendance.delete(item.id);
        } else {
          await this.apiWrite("attendance", item);
          await db.attendance.update(item.id, {
            dirty: 0,
          });
        }
      } catch {
        // Will retry
      }
    }
  }

  private async pushDirtyClassSchedules(): Promise<void> {
    const dirty = await db.classSchedules.where("dirty").equals(1).toArray();
    for (const item of dirty) {
      try {
        if (item._deleted) {
          await this.apiDelete("classSchedules", item.id);
          await db.classSchedules.delete(item.id);
        } else {
          await this.apiWrite("classSchedules", item);
          await db.classSchedules.update(item.id, {
            dirty: 0,
          });
        }
      } catch {
        // Will retry
      }
    }
  }

  private async pushDirtyAssessments(): Promise<void> {
    const dirty = await db.assessments.where("dirty").equals(1).toArray();
    for (const item of dirty) {
      try {
        if (item._deleted) {
          await this.apiDelete("assessments", item.id);
          await db.assessments.delete(item.id);
        } else {
          await this.apiWrite("assessments", item);
          await db.assessments.update(item.id, {
            dirty: 0,
          });
        }
      } catch {
        // Will retry
      }
    }
  }

  // ─── API helpers ───────────────────────────────────────────

  private async apiWrite(table: SyncableTable, data: unknown): Promise<{ updatedAt: string }> {
    const response = await fetch("/api/sync/write", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ table, action: "upsert", data }),
    });
    if (!response.ok) throw new Error(`API write failed: ${response.status}`);
    return response.json();
  }

  private async apiDelete(table: SyncableTable, id: string): Promise<void> {
    const response = await fetch("/api/sync/write", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ table, action: "delete", data: { id } }),
    });
    if (!response.ok) throw new Error(`API delete failed: ${response.status}`);
  }

  // ─── Realtime: Handle incoming changes from other devices ──

  async handleRealtimeEvent(
    table: SyncableTable,
    eventType: "INSERT" | "UPDATE" | "DELETE",
    record: Record<string, unknown>
  ): Promise<void> {
    const id = record.id as string;
    if (!id) return;

    const dexieTable = db[table];

    if (eventType === "DELETE") {
      const local = await dexieTable.get(id);
      if (local && !local.dirty) {
        await dexieTable.delete(id);
      }
      // If local has dirty changes, keep local (last-write-wins)
      return;
    }

    // INSERT or UPDATE
    const local = await dexieTable.get(id);
    const incoming = normalizeSyncRecord(
      table,
      record,
      local as unknown as Record<string, unknown> | undefined
    );
    const incomingUpdatedAt = incoming.updatedAt as string | undefined;

    if (!local) {
      // New from another device — upsert
      await dexieTable.put({ ...incoming, dirty: 0, _deleted: 0 } as any);
    } else if (local.dirty) {
      // Local has unsynced changes — keep local if newer
      const localUpdatedAt = (local as unknown as Record<string, unknown>).updatedAt as string | undefined;
      if (incomingUpdatedAt && localUpdatedAt && new Date(incomingUpdatedAt) > new Date(localUpdatedAt)) {
        await dexieTable.put({ ...incoming, dirty: 0, _deleted: 0 } as any);
      }
      // Otherwise discard incoming
    } else {
      // No local changes — apply incoming
      await dexieTable.put({ ...incoming, dirty: 0, _deleted: 0 } as any);
    }
  }

  /**
   * Handles Realtime changes for read-model tables (focus_sessions, routine_completions, partner_reactions, person_profiles).
   */
  async handleRealtimeAuxiliaryEvent(
    table: "focusSessions" | "routineCompletions" | "partnerReactions" | "personProfiles",
    eventType: "INSERT" | "UPDATE" | "DELETE",
    record: Record<string, unknown>
  ): Promise<void> {
    const id = record.id as string;
    if (!id) return;
    const dexieTable = db[table] as unknown as {
      put: (row: Record<string, unknown>) => Promise<unknown>;
      delete: (id: string) => Promise<unknown>;
    };

    if (eventType === "DELETE") {
      await dexieTable.delete(id).catch(() => {});
      return;
    }

    const snakeMaps: Record<typeof table, Record<string, string>> = {
      focusSessions: {
        user_id: "userId",
        profile_id: "profileId",
        share_with_partner: "shareWithPartner",
        target_type: "targetType",
        focus_rating: "focusRating",
        course_id: "courseId",
        task_id: "taskId",
        assessment_id: "assessmentId",
        project_id: "projectId",
        dsa_topic_id: "dsaTopicId",
        dsa_problem_id: "dsaProblemId",
        planned_minutes: "plannedMinutes",
        pomodoro_work_min: "pomodoroWorkMin",
        pomodoro_break_min: "pomodoroBreakMin",
        completed_cycles: "completedCycles",
        started_at: "startedAt",
        paused_at: "pausedAt",
        paused_seconds: "pausedSeconds",
        ended_at: "endedAt",
        duration_seconds: "durationSeconds",
        local_date: "localDate",
        updated_at: "updatedAt",
      },
      routineCompletions: {
        routine_id: "routineId",
        completed_at: "completedAt",
      },
      partnerReactions: {
        from_profile_id: "fromProfileId",
        to_profile_id: "toProfileId",
        target_type: "targetType",
        target_id: "targetId",
        created_at: "createdAt",
      },
      personProfiles: {
        owner_user_id: "ownerUserId",
        app_mode: "appMode",
        display_name: "displayName",
        avatar_url: "avatarUrl",
        accent_color: "accentColor",
        identity_color: "identityColor",
        theme_mode: "themeMode",
        daily_todo_goal: "dailyTodoGoal",
        daily_habit_goal: "dailyHabitGoal",
        daily_focus_goal_min: "dailyFocusGoalMin",
        pomodoro_work_min: "pomodoroWorkMin",
        short_break_min: "shortBreakMin",
        long_break_min: "longBreakMin",
        sound_enabled: "soundEnabled",
        auto_start_breaks: "autoStartBreaks",
        share_todos: "shareTodos",
        share_routines: "shareRoutines",
        share_habits: "shareHabits",
        share_live_focus: "shareLiveFocus",
        updated_at: "updatedAt",
      },
    };

    const map = snakeMaps[table];
    const mapped: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(record)) {
      mapped[map[k] ?? k] = v;
    }
    if (table === "routineCompletions" && typeof mapped.date === "string") {
      mapped.date = mapped.date.split("T")[0];
    }
    if (table === "focusSessions" && typeof mapped.localDate === "string") {
      mapped.localDate = mapped.localDate.split("T")[0];
    }
    await dexieTable.put(mapped).catch(() => {});
  }

  // ─── Cleanup ───────────────────────────────────────────────

  destroy(): void {
    this._realtimeUnsubscribe?.();
    this._realtimeUnsubscribe = null;
  }

  // ─── Pull: Incremental delta merge from server → Dexie ─────
  // Pushes dirty rows/outbox first, then pulls changes since lastDeltaCursor.

  private async getDeltaCursor(): Promise<string | null> {
    if (!("syncMeta" in db) || typeof db.syncMeta?.get !== "function") return null;
    try {
      const entry = await db.syncMeta.get(DELTA_CURSOR_KEY);
      return entry?.value ?? null;
    } catch {
      return null;
    }
  }

  private async setDeltaCursor(cursor: string): Promise<void> {
    if (!("syncMeta" in db) || typeof db.syncMeta?.put !== "function") return;
    try {
      await db.syncMeta.put({
        key: DELTA_CURSOR_KEY,
        value: cursor,
        updatedAt: new Date().toISOString(),
      });
    } catch {
      // Ignore in mocked/partial DB environments
    }
  }

  async pullAll(): Promise<void> {
    if (this._isSeeding) return;
    this._isSeeding = true;

    try {
      // Push dirty rows/outbox first so server has latest local changes
      await this.pushDirtyRows();

      const since = await this.getDeltaCursor();
      const deltaUrl = since
        ? `/api/sync/delta?since=${encodeURIComponent(since)}`
        : "/api/sync/delta";
      const response = await fetch(deltaUrl, { credentials: "include" });
      if (response.status === 401) {
        return;
      }
      if (!response.ok) throw new Error(`Pull failed: ${response.status}`);

      const data = await response.json();

      // Apply server-side deletions cleanly without clobbering local dirty rows
      const deletedMap = (data.deleted ?? {}) as Record<string, string[]>;
      for (const [tableName, ids] of Object.entries(deletedMap)) {
        if (!Array.isArray(ids) || ids.length === 0) continue;
        if (tableName === "routineCompletions") {
          await db.routineCompletions.bulkDelete(ids).catch(() => {});
        } else if ((SYNCABLE_TABLES as readonly string[]).includes(tableName)) {
          await this.applyDeletions(tableName as SyncableTable, ids);
        }
      }

      // Batched merge using bulkGet + bulkPut inside transaction
      await this.mergeTable("tasks", data.tasks);
      await this.mergeTable("courses", data.courses);
      await this.mergeTable("notes", data.notes);
      await this.mergeTable("routines", data.routines);
      await this.mergeTable("events", data.events);

      if (data.routineCompletions?.length) {
        await db.routineCompletions.bulkPut(data.routineCompletions);
      }
      await this.mergeTable("attendance", data.attendance);
      await this.mergeTable("classSchedules", data.classSchedules);
      await this.mergeTable("assessments", data.assessments);

      // Phase 4 read-model incremental merge
      await this.syncReadModels(data, false);

      const nextCursor = data.serverCursor || data.fetchedAt;
      if (nextCursor) {
        await this.setDeltaCursor(nextCursor);
      }
    } catch (error) {
      console.error("[SyncManager] Pull failed:", error);
      throw error;
    } finally {
      this._isSeeding = false;
    }
  }

  private async syncReadModels(
    data: Record<string, unknown>,
    replaceExisting: boolean
  ): Promise<void> {
    const readModelKeys = [
      "semesters",
      "gradingConfigs",
      "attendanceMarksConfigs",
      "academicCalendarEntries",
      "projects",
      "milestones",
      "dsaTopics",
      "dsaProblems",
      "dsaSettings",
      "focusSessions",
      "focusSettings",
      "dailyBriefs",
      "trips",
      "tripSegments",
      "userPrefs",
      "personProfiles",
      "partnerReactions",
    ] as const;

    for (const key of readModelKeys) {
      const rows = data[key] as Array<{ id: string }> | undefined;
      if (!Array.isArray(rows)) continue;
      const table = (db as unknown as Record<string, unknown>)[key] as
        | {
            clear?: () => Promise<void>;
            bulkPut?: (items: Array<Record<string, unknown>>) => Promise<unknown>;
          }
        | undefined;
      if (!table || typeof table.bulkPut !== "function") continue;

      if (replaceExisting && typeof table.clear === "function") {
        await table.clear().catch(() => {});
      }
      if (rows.length > 0) {
        await table.bulkPut(rows).catch(() => {});
      }
    }
  }

  private async applyDeletions(
    tableName: SyncableTable,
    ids: string[]
  ): Promise<void> {
    const table = db[tableName];
    if (typeof (table as any).bulkGet === "function" && typeof (table as any).bulkDelete === "function") {
      const locals = await (table as any).bulkGet(ids);
      const cleanIds: string[] = [];
      for (let i = 0; i < ids.length; i++) {
        const local = locals[i];
        if (local && !local.dirty) {
          cleanIds.push(ids[i]);
        }
      }
      if (cleanIds.length > 0) {
        await (table as any).bulkDelete(cleanIds);
      }
    }
  }

  private async mergeTable<T extends { id: string }>(
    tableName: SyncableTable,
    serverRows: T[] | undefined
  ): Promise<void> {
    if (!serverRows?.length) return;
    const table = db[tableName];

    const runMerge = async () => {
      if (typeof (table as any).bulkGet === "function" && typeof (table as any).bulkPut === "function") {
        const ids = serverRows.map((r) => r.id);
        const locals = await (table as any).bulkGet(ids);
        const rowsToPut: Record<string, unknown>[] = [];
        for (let i = 0; i < serverRows.length; i++) {
          const local = locals[i];
          if (local && local.dirty) {
            continue;
          }
          rowsToPut.push({ ...serverRows[i], dirty: 0, _deleted: 0 });
        }
        if (rowsToPut.length > 0) {
          await (table as any).bulkPut(rowsToPut);
        }
        return;
      }

      for (const row of serverRows) {
        const local = await table.get(row.id);
        if (local && (local as any).dirty) {
          continue;
        }
        await table.put({ ...row, dirty: 0, _deleted: 0 } as any);
      }
    };

    if (typeof db.transaction === "function") {
      await db.transaction("rw", table, runMerge);
    } else {
      await runMerge();
    }
  }
}

// Singleton
export const syncManager = new SyncManager();