export type ProfileSlotValue = "primary" | "partner";

export type OwnershipFilter = "mine" | "both" | "partner";
export type RoutineKindValue = "daily_task" | "habit";

export interface PartnerProfileSummary {
  id: string;
  slot: ProfileSlotValue;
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
}

export interface PartnerTaskItem {
  id: string;
  userId: string | null;
  profileId: string | null;
  ownerSlot: ProfileSlotValue;
  title: string;
  notes: string | null;
  dueDate: string | null;
  scheduledStart: string | null;
  scheduledEnd: string | null;
  priority: number;
  status: "open" | "done";
  completedAt: string | null;
  estimatedDuration: number | null;
  shareWithPartner: boolean;
  focusedMinutes: number;
  createdAt: string;
  updatedAt: string;
}

export interface PartnerRoutineItem {
  id: string;
  userId: string | null;
  profileId: string | null;
  ownerSlot: ProfileSlotValue;
  name: string;
  kind: RoutineKindValue;
  timeOfDay: "morning" | "afternoon" | "evening" | "anytime";
  specificTime: string | null;
  streakGoal: number | null;
  activeDays: string[];
  icon: string | null;
  color: string | null;
  targetValue: number | null;
  unit: string | null;
  shareWithPartner: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PartnerRoutineCompletionItem {
  id: string;
  routineId: string;
  date: string; // YYYY-MM-DD
  value: number;
  completedAt: string;
}

export interface PartnerFocusSessionItem {
  id: string;
  userId: string;
  profileId: string | null;
  ownerSlot: ProfileSlotValue;
  mode: "pomodoro" | "stopwatch";
  targetType: string;
  status: "active" | "paused" | "completed" | "cancelled";
  title: string;
  notes: string | null;
  focusRating: number | null;
  taskId: string | null;
  routineId: string | null;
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
  shareWithPartner: boolean;
  updatedAt: string;
}

export interface PartnerReactionItem {
  id: string;
  fromProfileId: string;
  toProfileId: string;
  targetType: "task" | "routine_completion" | "focus_session";
  targetId: string;
  emoji: string;
  message: string | null;
  createdAt: string;
}

export interface PartnerDsaActivityItem {
  id: string;
  userId: string;
  ownerSlot: ProfileSlotValue;
  problemTitle: string;
  difficulty: string | null;
  classification: string;
  timeSpentMin: number;
  attemptDate: string;
  attemptedAt: string;
  isRevision: boolean;
}

export interface PartnerBundle {
  slot: ProfileSlotValue;
  currentUserId: string;
  partnerUserId: string | null;
  partnerConnected: boolean;
  inviteCode: string | null;
  activeProfile: PartnerProfileSummary;
  otherProfile: PartnerProfileSummary;
  tasks: PartnerTaskItem[];
  routines: PartnerRoutineItem[];
  routineCompletions: PartnerRoutineCompletionItem[];
  focusSessions: PartnerFocusSessionItem[];
  reactions: PartnerReactionItem[];
  dsaActivity: PartnerDsaActivityItem[];
  serverTime: string;
}
