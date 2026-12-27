"use client";

import { useLiveQuery } from "dexie-react-hooks";
import {
  db,
  enqueueOutboxMutation,
  SYNC_STORAGE_KEYS,
  type SyncTask,
  type SyncCourse,
  type SyncNote,
  type SyncRoutine,
  type SyncEvent,
} from "./db";
import { syncManager } from "./sync-manager";
import { useCallback } from "react";

// ─── Read hooks (live queries from Dexie) ──────────────────

export interface PersonalOwnershipScope {
  activeUserId: string | null;
  excludedProfileIds: Set<string>;
}

export function getActiveUserIdFromStorage(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(SYNC_STORAGE_KEYS.ACTIVE_USER_ID);
  } catch {
    return null;
  }
}

export function isOwnedByCurrentUser(
  record: { userId?: string | null; profileId?: string | null },
  scope: PersonalOwnershipScope
): boolean {
  if (record.profileId && scope.excludedProfileIds.has(record.profileId)) {
    return false;
  }
  if (scope.activeUserId && record.userId && record.userId !== scope.activeUserId) {
    return false;
  }
  return true;
}

export async function getPersonalOwnershipScope(): Promise<PersonalOwnershipScope> {
  const activeUserId = getActiveUserIdFromStorage();
  const excludedProfileIds = new Set<string>();
  if ("personProfiles" in db && typeof db.personProfiles?.toArray === "function") {
    try {
      const profiles = await db.personProfiles.toArray();
      for (const p of profiles) {
        if (p.slot === "partner") {
          excludedProfileIds.add(p.id);
        }
      }
    } catch {
      // Ignore partial Dexie mocks in unit tests
    }
  }
  return { activeUserId, excludedProfileIds };
}

export function useTasks(filters?: {
  courseId?: string;
  projectId?: string;
  status?: "open" | "done" | "all";
  starred?: boolean;
}): SyncTask[] {
  const tasks = useLiveQuery(async () => {
    const scope = await getPersonalOwnershipScope();
    let collection = db.tasks.where("_deleted").equals(0);

    if (filters?.status && filters.status !== "all") {
      collection = db.tasks.where("status").equals(filters.status);
      // Re-apply _deleted filter for compound queries
      const all = await collection.toArray();
      return all
        .filter((t) => t._deleted === 0)
        .filter((t) => isOwnedByCurrentUser(t, scope))
        .filter((t) => !filters?.courseId || t.courseId === filters.courseId)
        .filter((t) => !filters?.projectId || t.projectId === filters.projectId)
        .filter((t) => filters?.starred === undefined || t.starred === filters.starred)
        .sort(taskSort);
    }

    const all = await collection.toArray();
    return all
      .filter((t) => isOwnedByCurrentUser(t, scope))
      .filter((t) => !filters?.courseId || t.courseId === filters.courseId)
      .filter((t) => !filters?.projectId || t.projectId === filters.projectId)
      .filter((t) => filters?.status === "all" || !filters?.status || t.status === filters.status)
      .filter((t) => filters?.starred === undefined || t.starred === filters.starred)
      .sort(taskSort);
  }, [filters?.courseId, filters?.projectId, filters?.status, filters?.starred]) ?? [];

  return tasks;
}

export function useTaskById(id: string): SyncTask | undefined {
  return useLiveQuery(async () => {
    const [task, scope] = await Promise.all([
      db.tasks.get(id),
      getPersonalOwnershipScope(),
    ]);
    if (!task || task._deleted || !isOwnedByCurrentUser(task, scope)) return undefined;
    return task;
  }, [id]);
}

export function useOpenTasks(): SyncTask[] {
  return useLiveQuery(async () => {
    const [tasks, scope] = await Promise.all([
      db.tasks.where("status").equals("open").toArray(),
      getPersonalOwnershipScope(),
    ]);
    return tasks
      .filter((t) => t._deleted === 0 && isOwnedByCurrentUser(t, scope))
      .sort(taskSort);
  }) ?? [];
}

export function useStarredTasks(): SyncTask[] {
  return useLiveQuery(async () => {
    const [tasks, scope] = await Promise.all([
      db.tasks.where("starred").equals(1).toArray(),
      getPersonalOwnershipScope(),
    ]);
    return tasks
      .filter(
        (t) =>
          t._deleted === 0 &&
          t.status === "open" &&
          isOwnedByCurrentUser(t, scope)
      )
      .sort(taskSort)
      .slice(0, 3);
  }) ?? [];
}

export function useCourses(filters?: { semesterId?: string }): SyncCourse[] {
  return useLiveQuery(async () => {
    let courses = await db.courses.where("_deleted").equals(0).toArray();
    if (filters?.semesterId) {
      courses = courses.filter((c) => c.semesterId === filters.semesterId);
    }
    return courses.sort((a, b) => a.name.localeCompare(b.name));
  }, [filters?.semesterId]) ?? [];
}

export function useCourseById(id: string): SyncCourse | undefined {
  return useLiveQuery(async () => {
    const course = await db.courses.get(id);
    if (!course || course._deleted) return undefined;
    return course;
  }, [id]);
}

export function useNotes(filters?: {
  courseId?: string;
  folderId?: string;
  isDocumentLibraryEntry?: boolean;
  search?: string;
}): SyncNote[] {
  return useLiveQuery(async () => {
    let notes = await db.notes.where("_deleted").equals(0).toArray();

    if (filters?.courseId) {
      notes = notes.filter((n) => n.courseId === filters.courseId);
    }
    if (filters?.folderId) {
      notes = notes.filter((n) => n.folderId === filters.folderId);
    }
    if (filters?.isDocumentLibraryEntry !== undefined) {
      notes = notes.filter((n) => n.isDocumentLibraryEntry === filters.isDocumentLibraryEntry);
    }
    if (filters?.search) {
      const q = filters.search.toLowerCase();
      notes = notes.filter(
        (n) =>
          n.title?.toLowerCase().includes(q) ||
          n.content.toLowerCase().includes(q)
      );
    }

    return notes.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }, [filters?.courseId, filters?.folderId, filters?.isDocumentLibraryEntry, filters?.search]) ?? [];
}

export function useNoteById(id: string): SyncNote | undefined {
  return useLiveQuery(async () => {
    const note = await db.notes.get(id);
    if (!note || note._deleted) return undefined;
    return note;
  }, [id]);
}

export function useRoutines(): SyncRoutine[] {
  return useLiveQuery(async () => {
    const [routines, scope] = await Promise.all([
      db.routines.where("_deleted").equals(0).toArray(),
      getPersonalOwnershipScope(),
    ]);
    return routines.filter((r) => isOwnedByCurrentUser(r, scope));
  }) ?? [];
}

export function useEvents(filters?: { from?: string; to?: string }): SyncEvent[] {
  return useLiveQuery(async () => {
    const rawEvents = await db.events.where("_deleted").equals(0).toArray();
    // Recover any rows previously written with snake_case columns from Realtime
    let events: SyncEvent[] = [];
    for (const e of rawEvents) {
      const raw = e as SyncEvent & {
        date_time?: string;
        end_time?: string | null;
        event_type?: string | null;
        recurrence_rule?: string | null;
        recurrence_end?: string | null;
      };
      const dateTime = e.dateTime || raw.date_time;
      if (!dateTime) continue;
      events.push({
        ...e,
        dateTime,
        endTime: e.endTime ?? raw.end_time ?? null,
        eventType: e.eventType ?? raw.event_type ?? "general",
        recurrenceRule: e.recurrenceRule ?? raw.recurrence_rule ?? null,
        recurrenceEnd: e.recurrenceEnd ?? raw.recurrence_end ?? null,
      });
    }

    if (filters?.from) {
      events = events.filter((e) => e.dateTime >= filters.from!);
    }
    if (filters?.to) {
      events = events.filter((e) => e.dateTime <= filters.to!);
    }

    return events.sort((a, b) => new Date(a.dateTime).getTime() - new Date(b.dateTime).getTime());
  }, [filters?.from, filters?.to]) ?? [];
}

export function useDeletedEventIds(): string[] {
  return useLiveQuery(async () => {
    const deleted = await db.events.where("_deleted").equals(1).toArray();
    return deleted.map((e) => e.id);
  }) ?? [];
}

export function useRoutineCompletions(routineId: string): { date: string; completedAt: string }[] {
  return useLiveQuery(async () => {
    return db.routineCompletions
      .where("routineId")
      .equals(routineId)
      .toArray();
  }, [routineId]) ?? [];
}

// ─── Write helpers (instant Dexie write + background API sync) ──

function generateId(): string {
  return crypto.randomUUID();
}

function nowIso(): string {
  return new Date().toISOString();
}

function hasOutboxSupport(): boolean {
  return "outbox" in db && typeof db.outbox?.where === "function";
}

async function queueMutationOrLegacyWrite(
  table: string,
  op: "upsert" | "delete",
  recordId: string,
  payload: Record<string, unknown>,
  legacyFallback: () => void
): Promise<void> {
  if (hasOutboxSupport()) {
    await enqueueOutboxMutation({ table, op, recordId, payload });
    void syncManager.refreshDirtyCount();
    syncManager.scheduleOutboxFlush();
    return;
  }
  legacyFallback();
}

export interface CreateTaskInput {
  id?: string;
  title: string;
  notes?: string;
  dueDate?: string;
  scheduledStart?: string | null;
  scheduledEnd?: string | null;
  priority?: number;
  courseId?: string;
  projectId?: string;
  starred?: boolean;
  estimatedDuration?: number;
  shareWithPartner?: boolean;
}

export async function createTask(data: CreateTaskInput): Promise<string> {
  const id = data.id ?? generateId();
  const updatedAt = nowIso();

  // Resolve denormalized course/project names
  let courseName: string | null = null;
  let courseColor: string | null = null;
  if (data.courseId) {
    const course = await db.courses.get(data.courseId);
    if (course) {
      courseName = course.name;
      courseColor = course.color;
    }
  }
  let projectName: string | null = null;
  let projectColor: string | null = null;

  const task: SyncTask = {
    id,
    userId: null, // Server sets this
    title: data.title,
    notes: data.notes ?? null,
    dueDate: data.dueDate ?? null,
    scheduledStart: data.scheduledStart ?? null,
    scheduledEnd: data.scheduledEnd ?? null,
    priority: data.priority ?? 2,
    status: "open",
    courseId: data.courseId ?? null,
    projectId: data.projectId ?? null,
    domainId: null,
    starred: data.starred ?? false,
    completedAt: null,
    estimatedDuration: data.estimatedDuration ?? null,
    sortPriority: null,
    shareWithPartner: data.shareWithPartner ?? true,
    createdAt: updatedAt,
    updatedAt,
    courseName,
    courseColor,
    projectName,
    projectColor,
    dirty: 1,
    _deleted: 0,
  };

  await db.tasks.put(task);

  await queueMutationOrLegacyWrite(
    "tasks",
    "upsert",
    id,
    task as unknown as Record<string, unknown>,
    () => {
      if (typeof fetch !== "undefined") {
        fetch("/api/sync/write", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ table: "tasks", action: "upsert", data: task }),
        })
          .then((r) => r.json())
          .then((serverTask) => {
            db.tasks.update(id, { dirty: 0, updatedAt: serverTask.updatedAt });
          })
          .catch(() => {}); // Will retry via pushDirtyRows
      }
    }
  );

  return id;
}

export function useCreateTask() {
  return useCallback((data: CreateTaskInput) => createTask(data), []);
}

export async function updateTask(
  id: string,
  data: Partial<Omit<SyncTask, "id" | "createdAt" | "dirty" | "_deleted">>
): Promise<void> {
  const existing = await db.tasks.get(id);
  if (!existing) return;

  const updatedAt = nowIso();
  await db.tasks.update(id, { ...data, updatedAt, dirty: 1 });

  await queueMutationOrLegacyWrite(
    "tasks",
    "upsert",
    id,
    { id, ...data, updatedAt } as Record<string, unknown>,
    () => {
      if (typeof fetch !== "undefined") {
        fetch("/api/sync/write", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ table: "tasks", action: "upsert", data: { id, ...data, updatedAt } }),
        })
          .then((r) => r.json())
          .then((serverTask) => {
            db.tasks.update(id, { dirty: 0, updatedAt: serverTask.updatedAt });
          })
          .catch(() => {});
      }
    }
  );
}

export function useUpdateTask() {
  return useCallback(
    (id: string, data: Partial<Omit<SyncTask, "id" | "createdAt" | "dirty" | "_deleted">>) =>
      updateTask(id, data),
    []
  );
}

export async function deleteTask(id: string): Promise<void> {
  // Soft-delete locally
  await db.tasks.update(id, { _deleted: 1, dirty: 1, updatedAt: nowIso() });

  await queueMutationOrLegacyWrite(
    "tasks",
    "delete",
    id,
    { id },
    () => {
      if (typeof fetch !== "undefined") {
        fetch("/api/sync/write", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ table: "tasks", action: "delete", data: { id } }),
        })
          .then(() => {
            db.tasks.delete(id); // Hard delete after successful API call
          })
          .catch(() => {}); // Will retry via pushDirtyRows
      }
    }
  );
}

export function useDeleteTask() {
  return useCallback((id: string) => deleteTask(id), []);
}

export async function toggleTaskDone(id: string): Promise<void> {
  const task = await db.tasks.get(id);
  if (!task) return;

  const newStatus = task.status === "done" ? "open" : "done";
  const updatedAt = nowIso();
  const completedAt = newStatus === "done" ? updatedAt : null;

  await db.tasks.update(id, {
    status: newStatus,
    completedAt,
    updatedAt,
    dirty: 1,
  });

  if (typeof fetch !== "undefined") {
    fetch("/api/sync/write", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        table: "tasks",
        action: "upsert",
        data: { id, status: newStatus, completedAt, updatedAt },
      }),
    })
      .then((r) => r.json())
      .then((serverTask) => {
        db.tasks.update(id, { dirty: 0, updatedAt: serverTask.updatedAt });
      })
      .catch(() => {});
  }
}

export function useToggleTaskDone() {
  return useCallback((id: string) => toggleTaskDone(id), []);
}

export async function toggleTaskStarred(id: string): Promise<void> {
  const task = await db.tasks.get(id);
  if (!task) return;

  const updatedAt = nowIso();
  await db.tasks.update(id, {
    starred: !task.starred,
    updatedAt,
    dirty: 1,
  });

  if (typeof fetch !== "undefined") {
    fetch("/api/sync/write", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        table: "tasks",
        action: "upsert",
        data: { id, starred: !task.starred, updatedAt },
      }),
    })
      .then((r) => r.json())
      .then((serverTask) => {
        db.tasks.update(id, { dirty: 0, updatedAt: serverTask.updatedAt });
      })
      .catch(() => {});
  }
}

export function useToggleTaskStarred() {
  return useCallback((id: string) => toggleTaskStarred(id), []);
}

// ─── Notes write hooks ──────────────────────────────────────

export interface CreateNoteInput {
  id?: string;
  title?: string;
  content: string;
  sourceType?: string;
  sourceLink?: string;
  tags?: string[];
  courseId?: string;
  taskId?: string;
  projectId?: string;
  folderId?: string | null;
}

export async function createNote(data: CreateNoteInput): Promise<string> {
  const id = data.id ?? generateId();
  const updatedAt = nowIso();

  let courseName: string | null = null;
  let courseColor: string | null = null;
  if (data.courseId) {
    const course = await db.courses.get(data.courseId);
    if (course) {
      courseName = course.name;
      courseColor = course.color;
    }
  }

  const note: SyncNote = {
    id,
    userId: null,
    title: data.title ?? null,
    content: data.content,
    sourceType: data.sourceType ?? "typed",
    sourceLink: data.sourceLink ?? null,
    tags: data.tags ?? [],
    courseId: data.courseId ?? null,
    taskId: data.taskId ?? null,
    projectId: data.projectId ?? null,
    isDocumentLibraryEntry: false,
    folderId: data.folderId ?? null,
    documentType: null,
    s3Key: null,
    s3Url: null,
    fileSize: null,
    fileName: null,
    mimeType: null,
    pageCount: null,
    thumbnailUrl: null,
    originalUrl: null,
    embedHtml: null,
    extractedText: null,
    lastViewedAt: null,
    viewCount: 0,
    isPinned: false,
    isFavorite: false,
    lastReviewedAt: null,
    reviewCount: 0,
    createdAt: updatedAt,
    updatedAt,
    courseName,
    courseColor,
    folderName: null,
    folderType: null,
    folderColor: null,
    dirty: 1,
    _deleted: 0,
  };

  await db.notes.put(note);

  await queueMutationOrLegacyWrite(
    "notes",
    "upsert",
    id,
    note as unknown as Record<string, unknown>,
    () => {
      if (typeof fetch !== "undefined") {
        fetch("/api/sync/write", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ table: "notes", action: "upsert", data: note }),
        })
          .then((r) => r.json())
          .then((serverNote) => {
            db.notes.update(id, { dirty: 0, updatedAt: serverNote.updatedAt });
          })
          .catch(() => {});
      }
    }
  );

  return id;
}

export function useCreateNote() {
  return useCallback((data: CreateNoteInput) => createNote(data), []);
}

export async function updateNote(
  id: string,
  data: Partial<Omit<SyncNote, "id" | "createdAt" | "dirty" | "_deleted">>
): Promise<void> {
  const updatedAt = nowIso();
  await db.notes.update(id, { ...data, updatedAt, dirty: 1 });

  await queueMutationOrLegacyWrite(
    "notes",
    "upsert",
    id,
    { id, ...data, updatedAt } as Record<string, unknown>,
    () => {
      if (typeof fetch !== "undefined") {
        fetch("/api/sync/write", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ table: "notes", action: "upsert", data: { id, ...data, updatedAt } }),
        })
          .then((r) => r.json())
          .then((serverNote) => {
            db.notes.update(id, { dirty: 0, updatedAt: serverNote.updatedAt });
          })
          .catch(() => {});
      }
    }
  );
}

export function useUpdateNote() {
  return useCallback(
    (id: string, data: Partial<Omit<SyncNote, "id" | "createdAt" | "dirty" | "_deleted">>) =>
      updateNote(id, data),
    []
  );
}

export async function deleteNote(id: string): Promise<void> {
  await db.notes.update(id, { _deleted: 1, dirty: 1, updatedAt: nowIso() });

  await queueMutationOrLegacyWrite(
    "notes",
    "delete",
    id,
    { id },
    () => {
      if (typeof fetch !== "undefined") {
        fetch("/api/sync/write", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ table: "notes", action: "delete", data: { id } }),
        })
          .then(() => {
            db.notes.delete(id);
          })
          .catch(() => {});
      }
    }
  );
}

export function useDeleteNote() {
  return useCallback((id: string) => deleteNote(id), []);
}

// ─── Course write hooks ─────────────────────────────────────

export function useCreateCourse() {
  return useCallback(async (data: {
    semesterId: string;
    name: string;
    code?: string;
    credits: number;
    instructor?: string;
    color?: string;
    targetGrade?: string;
  }) => {
    const id = generateId();
    const updatedAt = nowIso();

    const course: SyncCourse = {
      id,
      semesterId: data.semesterId,
      name: data.name,
      code: data.code ?? null,
      credits: data.credits,
      instructor: data.instructor ?? null,
      color: data.color ?? null,
      targetGrade: data.targetGrade ?? null,
      attendanceMode: "auto",
      manualPresent: null,
      manualTotalClasses: null,
      createdAt: updatedAt,
      updatedAt,
      dirty: 1,
      _deleted: 0,
    };

    await db.courses.put(course);
    if ("assessments" in db && typeof db.assessments?.put === "function") {
      await db.assessments
        .put({
          id: `${id}_attendance`,
          courseId: id,
          componentType: "attendance",
          date: null,
          maxMarks: 5,
          obtainedMarks: null,
          courseName: course.name,
          courseColor: course.color,
          dirty: 0,
          _deleted: 0,
        })
        .catch(() => {});
    }

    await queueMutationOrLegacyWrite(
      "courses",
      "upsert",
      id,
      course as unknown as Record<string, unknown>,
      () => {
        fetch("/api/sync/write", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ table: "courses", action: "upsert", data: course }),
        })
          .then((r) => r.json())
          .then((serverCourse) => {
            db.courses.update(id, { dirty: 0, updatedAt: serverCourse.updatedAt });
          })
          .catch(() => {});
      }
    );

    return id;
  }, []);
}

export function useUpdateCourse() {
  return useCallback(async (id: string, data: Partial<Omit<SyncCourse, "id" | "createdAt" | "dirty" | "_deleted">>) => {
    const updatedAt = nowIso();
    await db.courses.update(id, { ...data, updatedAt, dirty: 1 });

    await queueMutationOrLegacyWrite(
      "courses",
      "upsert",
      id,
      { id, ...data, updatedAt } as Record<string, unknown>,
      () => {
        fetch("/api/sync/write", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ table: "courses", action: "upsert", data: { id, ...data, updatedAt } }),
        })
          .then((r) => r.json())
          .then((serverCourse) => {
            db.courses.update(id, { dirty: 0, updatedAt: serverCourse.updatedAt });
          })
          .catch(() => {});
      }
    );
  }, []);
}

export function useDeleteCourse() {
  return useCallback(async (id: string) => {
    await db.courses.update(id, { _deleted: 1, dirty: 1, updatedAt: nowIso() });
    await Promise.all([
      db.assessments.where("courseId").equals(id).delete().catch(() => {}),
      db.classSchedules.where("courseId").equals(id).delete().catch(() => {}),
      db.attendance.where("courseId").equals(id).delete().catch(() => {}),
    ]);

    await queueMutationOrLegacyWrite(
      "courses",
      "delete",
      id,
      { id },
      () => {
        fetch("/api/sync/write", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ table: "courses", action: "delete", data: { id } }),
        })
          .then(() => {
            db.courses.delete(id);
          })
          .catch(() => {});
      }
    );
  }, []);
}

// ─── Event write hooks ──────────────────────────────────────

export function useCreateEvent() {
  return useCallback(async (data: {
    title: string;
    dateTime: string;
    endTime?: string;
    location?: string;
    notes?: string;
    eventType?: string;
    recurrenceRule?: string;
    recurrenceEnd?: string;
    parentEventId?: string;
  }) => {
    const id = generateId();
    const createdAt = nowIso();

    const event: SyncEvent = {
      id,
      userId: null,
      title: data.title,
      dateTime: data.dateTime,
      endTime: data.endTime ?? null,
      location: data.location ?? null,
      notes: data.notes ?? null,
      eventType: data.eventType ?? "general",
      recurrenceRule: data.recurrenceRule ?? null,
      recurrenceEnd: data.recurrenceEnd ?? null,
      parentEventId: data.parentEventId ?? null,
      createdAt,
      updatedAt: createdAt,
      dirty: 1,
      _deleted: 0,
    };

    await db.events.put(event);

    fetch("/api/sync/write", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ table: "events", action: "upsert", data: event }),
    })
      .then(async (r) => {
        if (!r.ok) throw new Error(`Write failed: ${r.status}`);
        return r.json();
      })
      .then((serverEvent) => {
        db.events.update(id, { dirty: 0, updatedAt: serverEvent.updatedAt ?? createdAt });
      })
      .catch(() => {});

    return id;
  }, []);
}

export function useUpdateEvent() {
  return useCallback(async (
    id: string,
    updates: Partial<{
      title: string;
      dateTime: string;
      endTime: string | null;
      location: string | null;
      notes: string | null;
      eventType: string;
      recurrenceRule: string | null;
      recurrenceEnd: string | null;
    }>
  ) => {
    const updatedAt = nowIso();
    const count = await db.events.update(id, { ...updates, dirty: 1, updatedAt });

    let payload = await db.events.get(id);
    if (!count || !payload) {
      payload = {
        id,
        userId: null,
        title: updates.title ?? "",
        dateTime: updates.dateTime ?? updatedAt,
        endTime: updates.endTime ?? null,
        location: updates.location ?? null,
        notes: updates.notes ?? null,
        eventType: updates.eventType ?? "general",
        recurrenceRule: updates.recurrenceRule ?? null,
        recurrenceEnd: updates.recurrenceEnd ?? null,
        parentEventId: null,
        createdAt: updatedAt,
        updatedAt,
        dirty: 1,
        _deleted: 0,
      };
      await db.events.put(payload);
    }

    fetch("/api/sync/write", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ table: "events", action: "upsert", data: payload }),
    })
      .then(async (r) => {
        if (!r.ok) throw new Error(`Write failed: ${r.status}`);
        return r.json();
      })
      .then((serverEvent) => {
        db.events.update(id, { dirty: 0, updatedAt: serverEvent.updatedAt ?? updatedAt });
      })
      .catch(() => {});
  }, []);
}

export function useDeleteEvent() {
  return useCallback(async (id: string) => {
    await db.events.update(id, { _deleted: 1, dirty: 1 });

    fetch("/api/sync/write", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ table: "events", action: "delete", data: { id } }),
    })
      .then((r) => {
        if (!r.ok) throw new Error(`Delete failed: ${r.status}`);
        return db.events.delete(id);
      })
      .catch(() => {});
  }, []);
}

// ─── Routine write hooks ────────────────────────────────────

export async function createRoutineOffline(data: {
  name: string;
  timeOfDay: string;
  specificTime?: string;
  activeDays?: string[];
  streakGoal?: number | null;
}): Promise<string> {
  const id = generateId();
  const updatedAt = nowIso();

  const routine: SyncRoutine = {
    id,
    userId: null,
    name: data.name,
    timeOfDay: data.timeOfDay,
    specificTime: data.specificTime ?? null,
    streakGoal: data.streakGoal ?? null,
    activeDays: data.activeDays ?? [],
    category: null,
    flowTrigger: null,
    createdAt: updatedAt,
    updatedAt,
    dirty: 1,
    _deleted: 0,
  };

  await db.routines.put(routine);

  await queueMutationOrLegacyWrite(
    "routines",
    "upsert",
    id,
    routine as unknown as Record<string, unknown>,
    () => {
      fetch("/api/sync/write", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ table: "routines", action: "upsert", data: routine }),
      })
        .then((r) => r.json())
        .then((serverRoutine) => {
          db.routines.update(id, { dirty: 0, updatedAt: serverRoutine.updatedAt });
        })
        .catch(() => {});
    }
  );

  return id;
}

export function useCreateRoutine() {
  return useCallback(
    (data: {
      name: string;
      timeOfDay: string;
      specificTime?: string;
      activeDays?: string[];
      streakGoal?: number | null;
    }) => createRoutineOffline(data),
    []
  );
}

export async function updateRoutineOffline(
  id: string,
  data: Partial<Omit<SyncRoutine, "id" | "createdAt" | "dirty" | "_deleted">>
): Promise<void> {
  const existing = await db.routines.get(id);
  const updatedAt = nowIso();
  if (existing) {
    await db.routines.update(id, { ...data, updatedAt, dirty: 1 });
  }
  const merged = existing
    ? { ...existing, ...data, updatedAt }
    : { id, ...data, updatedAt };

  await queueMutationOrLegacyWrite(
    "routines",
    "upsert",
    id,
    merged as Record<string, unknown>,
    () => {
      fetch("/api/sync/write", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ table: "routines", action: "upsert", data: merged }),
      })
        .then((r) => r.json())
        .then((serverRoutine) => {
          db.routines.update(id, { dirty: 0, updatedAt: serverRoutine.updatedAt });
        })
        .catch(() => {});
    }
  );
}

export function useUpdateRoutine() {
  return useCallback(
    (
      id: string,
      data: Partial<Omit<SyncRoutine, "id" | "createdAt" | "dirty" | "_deleted">>
    ) => updateRoutineOffline(id, data),
    []
  );
}

export async function deleteRoutineOffline(id: string): Promise<void> {
  await db.routines.update(id, { _deleted: 1, dirty: 1, updatedAt: nowIso() });

  await queueMutationOrLegacyWrite(
    "routines",
    "delete",
    id,
    { id },
    () => {
      fetch("/api/sync/write", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ table: "routines", action: "delete", data: { id } }),
      })
        .then(() => {
          db.routines.delete(id);
        })
        .catch(() => {});
    }
  );
}

export function useDeleteRoutine() {
  return useCallback((id: string) => deleteRoutineOffline(id), []);
}

export async function toggleRoutineCompletionOffline(input: {
  routineId: string;
  dateStr: string;
  completed: boolean;
}): Promise<void> {
  const completionId = `${input.routineId}_${input.dateStr}`;
  const completedAt = nowIso();

  if (input.completed) {
    await db.routineCompletions.put({
      id: completionId,
      routineId: input.routineId,
      date: input.dateStr,
      completedAt,
    });
    await queueMutationOrLegacyWrite(
      "routineCompletions",
      "upsert",
      completionId,
      { routineId: input.routineId, date: input.dateStr, completedAt },
      () => {}
    );
  } else {
    await db.routineCompletions
      .where("routineId")
      .equals(input.routineId)
      .and((c) => c.date === input.dateStr)
      .delete();
    await queueMutationOrLegacyWrite(
      "routineCompletions",
      "delete",
      completionId,
      { routineId: input.routineId, date: input.dateStr },
      () => {}
    );
  }
}

export async function markAttendanceBatchOffline(
  items: Array<{
    courseId: string;
    classScheduleId: string | null;
    date: string;
    status: "present" | "absent" | "cancelled" | "unmarked";
  }>
): Promise<void> {
  for (const item of items) {
    const recordId = item.classScheduleId
      ? `${item.classScheduleId}_${item.date}`
      : `${item.courseId}_${item.date}`;
    const dbStatus = item.status === "unmarked" ? "not_marked" : item.status;
    await db.attendance.put({
      id: recordId,
      courseId: item.courseId,
      date: item.date,
      status: dbStatus,
      dirty: 1,
      _deleted: 0,
    });
    await enqueueOutboxMutation({
      table: "attendance",
      op: "upsert",
      recordId,
      payload: {
        courseId: item.courseId,
        classScheduleId: item.classScheduleId,
        date: item.date,
        status: dbStatus,
      },
    });
  }
  void syncManager.refreshDirtyCount();
  syncManager.scheduleOutboxFlush();
}

// ─── Sort helpers ───────────────────────────────────────────

function taskSort(a: SyncTask, b: SyncTask): number {
  // Sort by sortPriority (nulls last), then priority, then dueDate
  if (a.sortPriority !== null && b.sortPriority !== null) {
    return a.sortPriority - b.sortPriority;
  }
  if (a.sortPriority !== null) return -1;
  if (b.sortPriority !== null) return 1;

  if (a.priority !== b.priority) return a.priority - b.priority;

  if (a.dueDate && b.dueDate) return a.dueDate.localeCompare(b.dueDate);
  if (a.dueDate) return -1;
  if (b.dueDate) return 1;

  return 0;
}
