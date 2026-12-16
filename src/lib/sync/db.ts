import Dexie, { type Table } from "dexie";

// ─── Mirror types (Prisma fields + sync metadata) ──────────

export interface SyncTask {
  id: string;
  userId: string | null;
  profileId?: string | null;
  shareWithPartner?: boolean;
  scheduledStart?: string | null;
  scheduledEnd?: string | null;
  title: string;
  notes: string | null;
  dueDate: string | null; // ISO string
  priority: number;
  status: "open" | "done";
  courseId: string | null;
  projectId: string | null;
  domainId: string | null;
  starred: boolean;
  completedAt: string | null;
  estimatedDuration: number | null;
  sortPriority: number | null;
  createdAt: string;
  updatedAt: string;
  // Denormalized join data for display
  courseName: string | null;
  courseColor: string | null;
  projectName: string | null;
  projectColor: string | null;
  // Sync metadata
  dirty: 0 | 1;
  _deleted: 0 | 1;
}

export interface SyncCourse {
  id: string;
  semesterId: string;
  name: string;
  code: string | null;
  credits: number;
  instructor: string | null;
  color: string | null;
  targetGrade: string | null;
  attendanceMode: "auto" | "manual" | null;
  manualPresent: number | null;
  manualTotalClasses: number | null;
  createdAt: string;
  updatedAt: string;
  // Sync metadata
  dirty: 0 | 1;
  _deleted: 0 | 1;
}

export interface SyncNote {
  id: string;
  userId: string | null;
  title: string | null;
  content: string;
  sourceType: string;
  sourceLink: string | null;
  tags: string[];
  courseId: string | null;
  taskId: string | null;
  projectId: string | null;
  isDocumentLibraryEntry: boolean;
  folderId: string | null;
  documentType: string | null;
  s3Key: string | null;
  s3Url: string | null;
  fileSize: number | null;
  fileName: string | null;
  mimeType: string | null;
  pageCount: number | null;
  thumbnailUrl: string | null;
  originalUrl: string | null;
  embedHtml: string | null;
  extractedText: string | null;
  lastViewedAt: string | null;
  viewCount: number;
  isPinned: boolean;
  isFavorite: boolean;
  lastReviewedAt: string | null;
  reviewCount: number;
  createdAt: string;
  updatedAt: string;
  // Denormalized join data
  courseName: string | null;
  courseColor: string | null;
  folderName: string | null;
  folderType: string | null;
  folderColor: string | null;
  // Sync metadata
  dirty: 0 | 1;
  _deleted: 0 | 1;
}

export interface SyncRoutine {
  id: string;
  userId: string | null;
  profileId?: string | null;
  kind?: "daily_task" | "habit";
  icon?: string | null;
  color?: string | null;
  targetValue?: number | null;
  unit?: string | null;
  shareWithPartner?: boolean;
  name: string;
  timeOfDay: string;
  specificTime: string | null;
  streakGoal: number | null;
  activeDays: string[];
  category: string | null;
  flowTrigger: string | null;
  createdAt: string;
  updatedAt: string;
  // Sync metadata
  dirty: 0 | 1;
  _deleted: 0 | 1;
}

export interface SyncEvent {
  id: string;
  userId: string | null;
  title: string;
  dateTime: string; // ISO string
  endTime: string | null; // ISO string for event end time
  location: string | null;
  notes: string | null;
  eventType: string | null;
  // Recurring event support
  recurrenceRule: string | null; // iCal RRULE format
  recurrenceEnd: string | null; // ISO string when recurrence stops
  parentEventId: string | null; // Link to parent event for instances
  createdAt: string;
  updatedAt: string;
  // Sync metadata
  dirty: 0 | 1;
  _deleted: 0 | 1;
}

export interface SyncRoutineCompletion {
  id: string;
  routineId: string;
  date: string; // ISO date string (YYYY-MM-DD)
  value?: number;
  completedAt: string;
}

// ─── Extended sync types for caching ────────────────────────

export interface SyncAttendanceRecord {
  id: string;
  courseId: string;
  date: string; // ISO date string (YYYY-MM-DD)
  status: "present" | "absent" | "cancelled" | "not_marked";
  // Sync metadata
  dirty: 0 | 1;
  _deleted: 0 | 1;
}

export interface SyncClassSchedule {
  id: string;
  courseId: string;
  dayOfWeek: string; // "MON", "TUE", etc.
  startTime: string; // "HH:MM"
  endTime: string; // "HH:MM"
  location: string | null;
  effectiveStartDate: string | null;
  effectiveEndDate: string | null;
  // Denormalized course data
  courseName: string;
  courseCode: string | null;
  courseColor: string | null;
  // Sync metadata
  dirty: 0 | 1;
  _deleted: 0 | 1;
}

export interface SyncAssessment {
  id: string;
  courseId: string;
  componentType: string;
  date: string | null;
  maxMarks: number;
  obtainedMarks: number | null;
  // Denormalized course data
  courseName: string;
  courseColor: string | null;
  // Sync metadata
  dirty: 0 | 1;
  _deleted: 0 | 1;
}

export interface SyncMetaEntry {
  key: string;
  value: string;
  updatedAt: string;
}

export type OutboxMutationOp = "upsert" | "delete";
export type OutboxMutationStatus = "pending" | "syncing" | "failed";

export interface OutboxMutation {
  id?: number;
  clientMutationId: string;
  table: string;
  op: OutboxMutationOp;
  recordId: string;
  payload: Record<string, unknown>;
  status: OutboxMutationStatus;
  retryCount: number;
  lastError: string | null;
  createdAt: string;
}

// ─── Phase 4 Read-Model Interfaces ──────────────────────────

export interface SyncSemester {
  id: string;
  userId: string | null;
  name: string;
  startDate: string;
  endDate: string;
  gradingScale: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SyncGradingConfig {
  id: string;
  courseId: string | null;
  semesterId: string | null;
  minPercent: number;
  gradePoint: number;
}

export interface SyncAttendanceMarksConfig {
  id: string;
  courseId: string | null;
  semesterId: string | null;
  minPercent: number;
  marks: number;
}

export interface SyncAcademicCalendarEntry {
  id: string;
  userId: string;
  semesterId: string;
  kind: string;
  title: string;
  startDate: string;
  endDate: string;
  cancelsClasses: boolean;
  followsWeekday: number | null;
  notes: string | null;
  createdAt: string;
}

export interface SyncProject {
  id: string;
  domainId: string;
  domainName: string | null;
  domainColor: string | null;
  name: string;
  description: string | null;
  color: string | null;
  status: string;
  createdAt: string;
  updatedAt: string;
}

export interface SyncMilestone {
  id: string;
  projectId: string;
  name: string;
  weight: number;
  isDone: boolean;
  createdAt: string;
}

export interface SyncDsaTopic {
  id: string;
  userId: string;
  name: string;
  order: number;
  status: string;
  createdAt: string;
  updatedAt: string;
}

export interface SyncDsaProblem {
  id: string;
  userId: string;
  topicId: string;
  topicName: string;
  subtopic: string;
  title: string;
  difficulty: string | null;
  sourceUrl: string;
  platform: string;
  platformId: string | null;
  orderInTopic: number;
  tags: string[];
  archived: boolean;
  lastClassification: string | null;
  lastAttemptAt: string | null;
  intervalDays: number | null;
  consecutiveIndependent: number;
  nextRevisionDate: string | null;
  manualNextRevisionDate: string | null;
  updatedAt: string;
}

export interface SyncDsaSettings {
  id: string;
  userId: string;
  programmeStartDate: string;
  programmeLengthDays: number;
  phases: unknown;
  currentTopicId: string | null;
  todayProblemIds: string[] | null;
  lastBackupAt: string | null;
  updatedAt: string;
}

export interface SyncFocusSession {
  id: string;
  userId: string;
  profileId?: string | null;
  shareWithPartner?: boolean;
  mode: string;
  targetType: string;
  status: string;
  title: string;
  notes: string | null;
  focusRating: number | null;
  courseId: string | null;
  courseName: string | null;
  taskId: string | null;
  assessmentId: string | null;
  projectId: string | null;
  dsaTopicId: string | null;
  dsaProblemId: string | null;
  plannedMinutes: number | null;
  pomodoroWorkMin: number | null;
  pomodoroBreakMin: number | null;
  completedCycles: number;
  startedAt: string;
  pausedAt: string | null;
  pausedSeconds: number;
  endedAt: string | null;
  durationSeconds: number;
  localDate: string;
  updatedAt: string;
}

export interface SyncFocusSettings {
  id: string;
  userId: string;
  defaultMode: string;
  pomodoroWorkMin: number;
  shortBreakMin: number;
  longBreakMin: number;
  cyclesBeforeLongBreak: number;
  dailyGoalMinutes: number;
  autoStartBreaks: boolean;
  soundEnabled: boolean;
  updatedAt: string;
}

export interface SyncDailyBrief {
  id: string;
  userId: string;
  kind: string;
  forDate: string;
  generatedAt: string;
  payload: unknown;
}

export interface SyncTrip {
  id: string;
  userId: string;
  kind: string;
  title: string;
  bookingRef: string | null;
  passengers: unknown;
  notes: string | null;
  status: string;
  updatedAt: string;
}

export interface SyncTripSegment {
  id: string;
  tripId: string;
  userId: string;
  order: number;
  carrier: string;
  number: string;
  originCode: string;
  originName: string;
  originCity: string;
  destCode: string;
  destName: string;
  destCity: string;
  departAt: string;
  arriveAt: string;
  departTz: string;
  arriveTz: string;
  terminalDep: string | null;
  gateDep: string | null;
  terminalArr: string | null;
  seat: string | null;
  cabin: string | null;
  calendarEventId: string | null;
}

export interface SyncUserPrefs {
  id: string;
  userId: string;
  timezone: string;
  widgetOrder: string[];
  hiddenWidgets: string[];
  accentColor: string | null;
  themeMode: string;
  briefConfig: unknown;
  domains: Array<{ id: string; name: string; color: string | null; isDefault: boolean }>;
  updatedAt: string;
}

export interface SyncGoogleCalendarEvent {
  id: string;
  title: string;
  dateTime: string;
  endTime: string | null;
  location: string | null;
  notes: string | null;
  sourceName: string | null;
  sourceColor: string | null;
  isAllDay: boolean;
}

export interface SyncPersonProfile {
  id: string;
  ownerUserId: string;
  slot: "primary" | "partner";
  appMode: "full" | "partner_lite";
  displayName: string;
  username: string | null;
  avatarUrl: string | null;
  bio: string | null;
  accentColor: string | null;
  identityColor: string | null;
  themeMode: string;
  timezone: string;
  dailyTodoGoal: number;
  dailyHabitGoal: number;
  dailyFocusGoalMin: number;
  pomodoroWorkMin: number;
  shortBreakMin: number;
  longBreakMin: number;
  soundEnabled: boolean;
  autoStartBreaks: boolean;
  shareTodos: boolean;
  shareRoutines: boolean;
  shareHabits: boolean;
  shareLiveFocus: boolean;
  updatedAt: string;
}

export interface SyncPartnerReaction {
  id: string;
  fromProfileId: string;
  toProfileId: string;
  targetType: "task" | "routine_completion" | "focus_session";
  targetId: string;
  emoji: string;
  message: string | null;
  createdAt: string;
}

// ─── Database ──────────────────────────────────────────────

class SyncDatabase extends Dexie {
  tasks!: Table<SyncTask, string>;
  courses!: Table<SyncCourse, string>;
  notes!: Table<SyncNote, string>;
  routines!: Table<SyncRoutine, string>;
  events!: Table<SyncEvent, string>;
  routineCompletions!: Table<SyncRoutineCompletion, string>;
  // Extended tables for better caching
  attendance!: Table<SyncAttendanceRecord, string>;
  classSchedules!: Table<SyncClassSchedule, string>;
  assessments!: Table<SyncAssessment, string>;
  // Sync metadata and durable mutation outbox (v4)
  syncMeta!: Table<SyncMetaEntry, string>;
  outbox!: Table<OutboxMutation, number>;
  // Phase 4 read-model tables (v5)
  semesters!: Table<SyncSemester, string>;
  gradingConfigs!: Table<SyncGradingConfig, string>;
  attendanceMarksConfigs!: Table<SyncAttendanceMarksConfig, string>;
  academicCalendarEntries!: Table<SyncAcademicCalendarEntry, string>;
  projects!: Table<SyncProject, string>;
  milestones!: Table<SyncMilestone, string>;
  dsaTopics!: Table<SyncDsaTopic, string>;
  dsaProblems!: Table<SyncDsaProblem, string>;
  dsaSettings!: Table<SyncDsaSettings, string>;
  focusSessions!: Table<SyncFocusSession, string>;
  focusSettings!: Table<SyncFocusSettings, string>;
  dailyBriefs!: Table<SyncDailyBrief, string>;
  trips!: Table<SyncTrip, string>;
  tripSegments!: Table<SyncTripSegment, string>;
  userPrefs!: Table<SyncUserPrefs, string>;
  googleCalendarEvents!: Table<SyncGoogleCalendarEvent, string>;
  // Partner companion tables (v6)
  personProfiles!: Table<SyncPersonProfile, string>;
  partnerReactions!: Table<SyncPartnerReaction, string>;

  constructor() {
    super("AcademicCommandCenter");

    this.version(2).stores({
      tasks: "id, userId, status, courseId, projectId, starred, dirty, _deleted, [userId+status], [userId+courseId]",
      courses: "id, semesterId, dirty, _deleted",
      notes: "id, userId, courseId, taskId, projectId, folderId, isDocumentLibraryEntry, dirty, _deleted, [userId+courseId]",
      routines: "id, userId, identityId, dirty, _deleted",
      events: "id, userId, dateTime, eventType, parentEventId, dirty, _deleted",
      routineCompletions: "id, routineId, date, [routineId+date]",
      attendance: "id, courseId, date, status, dirty, _deleted, [courseId+date]",
      classSchedules: "id, courseId, dayOfWeek, dirty, _deleted, [courseId+dayOfWeek]",
      assessments: "id, courseId, date, dirty, _deleted, [courseId+date]",
    });

    this.version(3)
      .stores({
        routines: "id, userId, dirty, _deleted",
      })
      .upgrade(upgradeV2ToV3);

    this.version(4).stores({
      syncMeta: "key",
      outbox: "++id, &clientMutationId, table, recordId, status, createdAt",
    });

    this.version(5).stores({
      semesters: "id, userId, isActive",
      gradingConfigs: "id, semesterId, courseId",
      attendanceMarksConfigs: "id, semesterId, courseId",
      academicCalendarEntries: "id, semesterId, kind, startDate",
      projects: "id, domainId, status",
      milestones: "id, projectId",
      dsaTopics: "id, userId, order",
      dsaProblems: "id, userId, topicId, archived, nextRevisionDate",
      dsaSettings: "id, userId",
      focusSessions: "id, userId, status, localDate",
      focusSettings: "id, userId",
      dailyBriefs: "id, userId, kind, forDate",
      trips: "id, userId, status",
      tripSegments: "id, tripId, userId, departAt",
      userPrefs: "id, userId",
      googleCalendarEvents: "id, dateTime",
    });

    this.version(6).stores({
      tasks: "id, userId, profileId, status, courseId, projectId, starred, dirty, _deleted, [userId+status], [userId+courseId]",
      routines: "id, userId, profileId, kind, dirty, _deleted",
      focusSessions: "id, userId, profileId, status, localDate",
      personProfiles: "id, ownerUserId, slot",
      partnerReactions: "id, targetType, targetId, fromProfileId, createdAt",
    });
  }
}

/**
 * Migration handler from schema v2 to v3:
 * - Drops removed columns (energyRequirement, optimalTimeOfDay) from tasks
 * - Drops removed columns (identityId, energyImpact) from routines
 * - Removes identityId index from routines table
 * - Preserves all stored data for kept tables and columns
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function upgradeV2ToV3(tx: any) {
  // Drop removed columns from tasks
  await tx
    .table("tasks")
    .toCollection()
    .modify((task: Record<string, unknown>) => {
      delete task.energyRequirement;
      delete task.optimalTimeOfDay;
    });

  // Drop removed columns from routines
  await tx
    .table("routines")
    .toCollection()
    .modify((routine: Record<string, unknown>) => {
      delete routine.identityId;
      delete routine.energyImpact;
    });
}

export const db = new SyncDatabase();

if (typeof db.on === "function") {
  db.on("versionchange", () => {
    db.close();
  });
}

export const SYNC_STORAGE_KEYS = {
  INITIAL_SEED_DONE: "acc_initial_seed_done_v1",
  SEED_SCHEMA_VERSION: "acc_seed_schema_version",
  ACTIVE_USER_ID: "acc_active_user_id_v1",
} as const;

/**
 * Clears all local IndexedDB (Dexie) tables cleanly so switching accounts
 * or signing out never leaks habits, tasks, or stats to another user.
 */
export async function clearAllDexieTables(): Promise<void> {
  if (!db || !Array.isArray(db.tables)) return;
  await Promise.all(
    db.tables.map((table) => table.clear().catch(() => {}))
  );
}

/**
 * Clears local Dexie tables and sync user tracking flags on sign-out / account switch.
 */
export async function resetLocalSyncState(): Promise<void> {
  if (typeof window !== "undefined") {
    try {
      window.localStorage.removeItem(SYNC_STORAGE_KEYS.INITIAL_SEED_DONE);
      window.localStorage.removeItem(SYNC_STORAGE_KEYS.ACTIVE_USER_ID);
    } catch {
      // Ignore storage failures
    }
  }
  await clearAllDexieTables();
}

/**
 * Safely enqueue an offline-first mutation into the durable Dexie outbox.
 * Coalesces pending mutations targeting the same (table, recordId).
 */
export async function enqueueOutboxMutation(input: {
  table: string;
  op: OutboxMutationOp;
  recordId: string;
  payload: Record<string, unknown>;
}): Promise<void> {
  if (!("outbox" in db) || typeof db.outbox?.where !== "function") return;
  try {
    const existing = await db.outbox
      .where("recordId")
      .equals(input.recordId)
      .filter((row) => row.table === input.table && row.status !== "syncing")
      .first();

    const now = new Date().toISOString();
    if (existing?.id !== undefined) {
      await db.outbox.update(existing.id, {
        op: input.op,
        payload: input.op === "delete" ? input.payload : { ...existing.payload, ...input.payload },
        status: "pending",
        lastError: null,
        createdAt: now,
      });
    } else {
      const clientMutationId =
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
      await db.outbox.add({
        clientMutationId,
        table: input.table,
        op: input.op,
        recordId: input.recordId,
        payload: input.payload,
        status: "pending",
        retryCount: 0,
        lastError: null,
        createdAt: now,
      });
    }
  } catch {
    // Ignore in partial test mocks or storage quota edge cases
  }
}
