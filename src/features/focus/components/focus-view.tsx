"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  CheckCircle2,
  Loader2,
  Pause,
  Play,
  Settings2,
  SkipForward,
  Square,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useToggleTaskDone } from "@/lib/sync/hooks";
import type { FocusPageData } from "../lib/queries";
import {
  formatDurationClock,
  formatMinutesHuman,
  type FocusModeValue,
  type FocusSettingsData,
  type FocusTargetTypeValue,
} from "../lib/timer-math";
import { updateFocusSettingsAction } from "../lib/actions";
import { syncDexieAfterServerAction } from "@/lib/sync/local-mutations";
import { useFocusTimer, type StartFocusInput } from "./focus-provider";
import { FocusSemiGauge } from "./focus-semi-gauge";
import { FocusAnalytics } from "./focus-analytics";
import { FocusHistory } from "./focus-history";

type MainTab = "timer" | "analytics" | "history";

const TARGET_PILLS: Array<{ type: FocusTargetTypeValue; label: string }> = [
  { type: "course", label: "Subject" },
  { type: "assessment", label: "Assignment" },
  { type: "task", label: "Task" },
  { type: "dsa", label: "DSA" },
  { type: "project", label: "Project" },
  { type: "general", label: "General" },
];

export function FocusView({ data }: { data: FocusPageData }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const toggleTaskDone = useToggleTaskDone();
  const {
    activeTimer,
    snapshot,
    hydrateFromServer,
    startTimer,
    pauseTimer,
    resumeTimer,
    advancePhase,
    completeTimer,
    discardTimer,
  } = useFocusTimer();

  const [tab, setTab] = useState<MainTab>("timer");
  const [settings, setSettings] = useState<FocusSettingsData>(data.settings);
  const [mode, setMode] = useState<FocusModeValue>(data.settings.defaultMode);

  // Target selection state
  const [targetType, setTargetType] = useState<FocusTargetTypeValue>("course");
  const [courseId, setCourseId] = useState<string>(data.targets.courses[0]?.id ?? "");
  const [assessmentId, setAssessmentId] = useState<string>(
    data.targets.assessments[0]?.id ?? ""
  );
  const [taskId, setTaskId] = useState<string>(data.targets.tasks[0]?.id ?? "");
  const [projectId, setProjectId] = useState<string>(data.targets.projects[0]?.id ?? "");
  const [dsaTopicId, setDsaTopicId] = useState<string>("");
  const [dsaProblemId, setDsaProblemId] = useState<string>("");
  const [customTitle, setCustomTitle] = useState<string>("");

  // Dialog states
  const [finishOpen, setFinishOpen] = useState(false);
  const [finishRating, setFinishRating] = useState<number | null>(4);
  const [finishNotes, setFinishNotes] = useState("");
  const [markTaskDoneOnFinish, setMarkTaskDoneOnFinish] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [pendingSwitch, setPendingSwitch] = useState<StartFocusInput | null>(null);
  const [saving, startTransition] = useTransition();

  // Settings form draft
  const [draftSettings, setDraftSettings] = useState<FocusSettingsData>(data.settings);

  const handledQueryRef = useRef<string | null>(null);

  useEffect(() => {
    hydrateFromServer(data.activeSession);
  }, [data.activeSession, hydrateFromServer]);

  // Build resolved StartFocusInput from current picker state
  const resolvedPickerInput = useMemo((): StartFocusInput => {
    const custom = customTitle.trim();
    if (targetType === "course") {
      const course = data.targets.courses.find((c) => c.id === courseId);
      return {
        mode,
        targetType: "course",
        title: custom || course?.name || "Subject Study",
        courseId: course?.id ?? null,
        courseName: course?.name ?? null,
        settings,
      };
    }
    if (targetType === "assessment") {
      const a = data.targets.assessments.find((x) => x.id === assessmentId);
      const label = a ? `${a.courseName} · ${a.componentType.replace(/_/g, " ")}` : "Assignment Prep";
      return {
        mode,
        targetType: "assessment",
        title: custom || label,
        assessmentId: a?.id ?? null,
        courseId: a?.courseId ?? null,
        courseName: a?.courseName ?? null,
        settings,
      };
    }
    if (targetType === "task") {
      const t = data.targets.tasks.find((x) => x.id === taskId);
      return {
        mode,
        targetType: "task",
        title: custom || t?.title || "Task Focus",
        taskId: t?.id ?? null,
        courseId: t?.courseId ?? null,
        courseName: t?.courseName ?? null,
        projectId: t?.projectId ?? null,
        settings,
      };
    }
    if (targetType === "dsa") {
      const prob = data.targets.dsaProblems.find((p) => p.id === dsaProblemId);
      const topic = data.targets.dsaTopics.find(
        (t) => t.id === (prob?.topicId || dsaTopicId)
      );
      return {
        mode,
        targetType: "dsa",
        title:
          custom ||
          prob?.title ||
          (topic ? `DSA · ${topic.name}` : "DSA Practice"),
        dsaTopicId: topic?.id ?? (dsaTopicId || null),
        dsaProblemId: prob?.id ?? null,
        settings,
      };
    }
    if (targetType === "project") {
      const p = data.targets.projects.find((x) => x.id === projectId);
      return {
        mode,
        targetType: "project",
        title: custom || p?.name || "Project Work",
        projectId: p?.id ?? null,
        settings,
      };
    }
    return {
      mode,
      targetType: "general",
      title: custom || "Deep Work Session",
      settings,
    };
  }, [
    assessmentId,
    courseId,
    customTitle,
    data.targets,
    dsaProblemId,
    dsaTopicId,
    mode,
    projectId,
    settings,
    targetType,
    taskId,
  ]);

  // Handle cross-page deep-link launch (?start=1&targetType=...&targetId=...)
  useEffect(() => {
    const qs = searchParams.toString();
    if (!qs || handledQueryRef.current === qs) return;

    const startParam = searchParams.get("start");
    const qType = searchParams.get("targetType") as FocusTargetTypeValue | null;
    if (!qType) return;

    handledQueryRef.current = qs;

    const qId = searchParams.get("targetId") ?? undefined;
    const qMode = (searchParams.get("mode") as FocusModeValue | null) ?? settings.defaultMode;
    const qLabel = searchParams.get("label") ?? undefined;
    const qCourseId = searchParams.get("courseId") ?? undefined;
    const qDsaTopicId = searchParams.get("dsaTopicId") ?? undefined;
    const qDsaProblemId = searchParams.get("dsaProblemId") ?? undefined;

    // Pre-populate picker UI
    setTab("timer");
    setTargetType(qType);
    setMode(qMode);
    if (qType === "course" && qId) setCourseId(qId);
    if (qType === "assessment" && qId) setAssessmentId(qId);
    if (qType === "task" && qId) setTaskId(qId);
    if (qType === "project" && qId) setProjectId(qId);
    if (qType === "dsa") {
      if (qDsaTopicId) setDsaTopicId(qDsaTopicId);
      if (qDsaProblemId || qId) setDsaProblemId(qDsaProblemId ?? qId ?? "");
    }

    if (startParam === "1") {
      let title = qLabel || "";
      let resolvedCourseId = qCourseId ?? null;
      let resolvedCourseName: string | null = null;
      let resolvedTaskId: string | null = null;
      let resolvedAssessmentId: string | null = null;
      let resolvedProjectId: string | null = null;
      let resolvedDsaTopicId: string | null = qDsaTopicId ?? null;
      let resolvedDsaProblemId: string | null = qDsaProblemId ?? null;

      if (qType === "task" && qId) {
        resolvedTaskId = qId;
        const found = data.targets.tasks.find((t) => t.id === qId);
        if (found) {
          title = title || found.title;
          resolvedCourseId = resolvedCourseId ?? found.courseId;
          resolvedCourseName = found.courseName;
          resolvedProjectId = found.projectId;
        }
      } else if (qType === "course" && qId) {
        resolvedCourseId = qId;
        const found = data.targets.courses.find((c) => c.id === qId);
        if (found) {
          title = title || found.name;
          resolvedCourseName = found.name;
        }
      } else if (qType === "assessment" && qId) {
        resolvedAssessmentId = qId;
        const found = data.targets.assessments.find((a) => a.id === qId);
        if (found) {
          resolvedCourseId = found.courseId;
          resolvedCourseName = found.courseName;
          title =
            title || `${found.courseName} · ${found.componentType.replace(/_/g, " ")}`;
        }
      } else if (qType === "project" && qId) {
        resolvedProjectId = qId;
        const found = data.targets.projects.find((p) => p.id === qId);
        if (found) title = title || found.name;
      } else if (qType === "dsa") {
        const probId = qDsaProblemId ?? qId;
        if (probId) {
          resolvedDsaProblemId = probId;
          const foundProb = data.targets.dsaProblems.find((p) => p.id === probId);
          if (foundProb) {
            title = title || foundProb.title;
            resolvedDsaTopicId = foundProb.topicId;
          }
        }
        if (!title && resolvedDsaTopicId) {
          const foundTopic = data.targets.dsaTopics.find(
            (t) => t.id === resolvedDsaTopicId
          );
          if (foundTopic) title = `DSA · ${foundTopic.name}`;
        }
      }

      if (!title) {
        title =
          qType === "dsa"
            ? "DSA Practice"
            : qType === "course"
              ? "Subject Study"
              : qType === "assessment"
                ? "Assignment Prep"
                : qType === "task"
                  ? "Task Focus"
                  : qType === "project"
                    ? "Project Work"
                    : "Deep Work Session";
      }

      const launchInput: StartFocusInput = {
        mode: qMode,
        targetType: qType,
        title,
        courseId: resolvedCourseId,
        courseName: resolvedCourseName,
        taskId: resolvedTaskId,
        assessmentId: resolvedAssessmentId,
        projectId: resolvedProjectId,
        dsaTopicId: resolvedDsaTopicId,
        dsaProblemId: resolvedDsaProblemId,
        settings,
      };

      if (activeTimer) {
        setPendingSwitch(launchInput);
      } else {
        void startTimer(launchInput);
      }
      router.replace("/focus");
    }
  }, [activeTimer, data.targets, router, searchParams, settings, startTimer]);

  function handleStartClick() {
    void startTimer(resolvedPickerInput);
  }

  function handleOpenFinish() {
    setFinishRating(4);
    setFinishNotes("");
    setMarkTaskDoneOnFinish(false);
    setFinishOpen(true);
  }

  function handleConfirmFinish() {
    if (saving) return;
    const linkedTaskId = activeTimer?.taskId;
    const isDsa = activeTimer?.targetType === "dsa";
    startTransition(async () => {
      try {
        const res = await completeTimer({
          focusRating: finishRating,
          notes: finishNotes,
        });
        if (res.ok) {
          if (markTaskDoneOnFinish && linkedTaskId) {
            await toggleTaskDone(linkedTaskId);
          }
          setFinishOpen(false);
          toast.success(`Saved ${formatMinutesHuman(res.durationMinutes)} focus session`, {
            action: isDsa
              ? {
                  label: "Log DSA Attempt",
                  onClick: () => router.push("/dsa/problems"),
                }
              : undefined,
          });
        }
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Failed to save focus session");
      }
    });
  }

  function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    startTransition(async () => {
      try {
        const res = await updateFocusSettingsAction(draftSettings);
        if (res.ok) {
          setSettings(draftSettings);
          setMode(draftSettings.defaultMode);
          setSettingsOpen(false);
          syncDexieAfterServerAction();
          toast.success("Focus settings saved");
          router.refresh();
        } else {
          toast.error(res.error || "Failed to save settings");
        }
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Failed to save settings");
      }
    });
  }

  const displaySeconds = activeTimer && snapshot
    ? activeTimer.mode === "pomodoro"
      ? snapshot.phaseRemainingSeconds
      : snapshot.totalWorkSeconds
    : mode === "pomodoro"
      ? settings.pomodoroWorkMin * 60
      : 0;

  const gaugeProgress =
    activeTimer && snapshot
      ? snapshot.progressRatio
      : data.todaySummary.goalPercent / 100;

  const isOvertime =
    Boolean(activeTimer && snapshot) &&
    activeTimer?.mode === "pomodoro" &&
    (snapshot?.phaseRemainingSeconds ?? 0) < 0;

  const phaseLabel = !activeTimer
    ? mode === "pomodoro"
      ? `Pomodoro · ${settings.pomodoroWorkMin}m`
      : "Stopwatch"
    : activeTimer.mode === "stopwatch"
      ? "Stopwatch · Focusing"
      : isOvertime
        ? activeTimer.phase === "work"
          ? `Overtime · Block #${activeTimer.completedCycles + 1}`
          : "Break Overtime"
        : activeTimer.phase === "work"
          ? `Focus Block #${activeTimer.completedCycles + 1}`
          : activeTimer.phase === "short_break"
            ? "Short Break"
            : "Long Break";

  return (
    <div className="space-y-6">
      {/* Header + Tabs */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="page-heading">Focus</h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            Pomodoro & stopwatch tracker for subjects, assignments, tasks, and DSA.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex gap-1 p-1 bg-muted rounded-lg">
            {(
              [
                { id: "timer", label: "Timer" },
                { id: "analytics", label: "Analytics" },
                { id: "history", label: "History" },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`px-3 py-1.5 min-h-[36px] rounded-md text-xs font-medium transition-colors ${
                  tab === t.id
                    ? "bg-background text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={() => {
              setDraftSettings(settings);
              setSettingsOpen(true);
            }}
            aria-label="Focus timer settings"
            className="min-h-[44px] min-w-[44px]"
          >
            <Settings2 className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {tab === "timer" && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Main Timer Card */}
          <div className="lg:col-span-2 rounded-xl border border-border bg-card p-5 sm:p-6 space-y-6">
            {/* Mode Switcher when idle */}
            {!activeTimer ? (
              <div className="flex items-center justify-between gap-3">
                <div className="flex gap-1 p-1 bg-muted rounded-lg">
                  <button
                    type="button"
                    onClick={() => setMode("pomodoro")}
                    className={`px-3 py-1.5 min-h-[36px] rounded-md text-xs font-medium transition-colors ${
                      mode === "pomodoro"
                        ? "bg-foreground text-background"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    Pomodoro ({settings.pomodoroWorkMin}m)
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode("stopwatch")}
                    className={`px-3 py-1.5 min-h-[36px] rounded-md text-xs font-medium transition-colors ${
                      mode === "stopwatch"
                        ? "bg-foreground text-background"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    Stopwatch
                  </button>
                </div>

                <span className="text-xs text-muted-foreground font-mono">
                  Goal: {formatMinutesHuman(data.todaySummary.goalMinutes)}/day
                </span>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="section-label">Active Session</p>
                  <p className="text-base font-semibold text-foreground truncate">
                    {activeTimer.title}
                  </p>
                </div>
                <span className="rounded-md bg-muted px-2.5 py-1 text-xs font-medium text-foreground capitalize shrink-0">
                  {activeTimer.mode}
                </span>
              </div>
            )}

            {/* Semi-circle Timer Gauge */}
            <div className="flex flex-col items-center py-2">
              <FocusSemiGauge
                size="lg"
                progress={gaugeProgress}
                eyebrowText={phaseLabel}
                valueText={formatDurationClock(displaySeconds)}
                subText={
                  activeTimer && snapshot
                    ? activeTimer.mode === "pomodoro"
                      ? `Focused ${formatDurationClock(snapshot.totalWorkSeconds)} · ${activeTimer.completedCycles} cycle${activeTimer.completedCycles === 1 ? "" : "s"}`
                      : activeTimer.status === "paused"
                        ? "Paused"
                        : "Counting up"
                    : `${formatMinutesHuman(data.todaySummary.todayMinutes)} of ${formatMinutesHuman(data.todaySummary.goalMinutes)} today`
                }
              />

              {/* Controls */}
              <div className="flex flex-wrap items-center justify-center gap-2.5 mt-6">
                {!activeTimer ? (
                  <Button
                    type="button"
                    onClick={handleStartClick}
                    className="min-h-[44px] px-6 gap-2"
                  >
                    <Play className="h-4 w-4" />
                    Start {mode === "pomodoro" ? "Pomodoro" : "Stopwatch"}
                  </Button>
                ) : (
                  <>
                    {activeTimer.status === "active" ? (
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => void pauseTimer()}
                        className="min-h-[44px] px-5 gap-2"
                      >
                        <Pause className="h-4 w-4" />
                        Pause
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        onClick={() => void resumeTimer()}
                        className="min-h-[44px] px-5 gap-2"
                      >
                        <Play className="h-4 w-4" />
                        Resume
                      </Button>
                    )}

                    {activeTimer.mode === "pomodoro" && (
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => advancePhase(settings.autoStartBreaks)}
                        className="min-h-[44px] px-4 gap-1.5"
                      >
                        <SkipForward className="h-4 w-4" />
                        {activeTimer.phase === "work" ? "Take Break" : "Next Focus"}
                      </Button>
                    )}

                    <Button
                      type="button"
                      variant="default"
                      onClick={handleOpenFinish}
                      className="min-h-[44px] px-5 gap-2"
                    >
                      <Square className="h-3.5 w-3.5 fill-current" />
                      Finish & Save
                    </Button>

                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => void discardTimer()}
                      aria-label="Discard session"
                      className="min-h-[44px] text-muted-foreground hover:text-destructive"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </>
                )}
              </div>
            </div>

            {/* Target Selector (shown when idle) */}
            {!activeTimer && (
              <div className="border-t border-border pt-5 space-y-4">
                <p className="section-label">What are you focusing on?</p>

                <div className="flex flex-wrap gap-1.5">
                  {TARGET_PILLS.map((pill) => (
                    <button
                      key={pill.type}
                      type="button"
                      onClick={() => setTargetType(pill.type)}
                      className={`px-3 py-1.5 min-h-[40px] rounded-lg border text-xs font-medium transition-colors ${
                        targetType === pill.type
                          ? "bg-foreground text-background border-foreground"
                          : "border-border text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {pill.label}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {targetType === "course" && (
                    <div>
                      <label className="text-xs text-muted-foreground block mb-1">
                        Subject
                      </label>
                      <select
                        value={courseId}
                        onChange={(e) => setCourseId(e.target.value)}
                        className="w-full min-h-[44px] rounded-lg border border-input bg-background px-3 text-sm"
                      >
                        {data.targets.courses.length === 0 ? (
                          <option value="">No courses added yet</option>
                        ) : (
                          data.targets.courses.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.code ? `${c.code} · ${c.name}` : c.name}
                            </option>
                          ))
                        )}
                      </select>
                    </div>
                  )}

                  {targetType === "assessment" && (
                    <div>
                      <label className="text-xs text-muted-foreground block mb-1">
                        Assignment / Exam
                      </label>
                      <select
                        value={assessmentId}
                        onChange={(e) => setAssessmentId(e.target.value)}
                        className="w-full min-h-[44px] rounded-lg border border-input bg-background px-3 text-sm"
                      >
                        {data.targets.assessments.length === 0 ? (
                          <option value="">No assessments added yet</option>
                        ) : (
                          data.targets.assessments.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.courseName} · {a.componentType.replace(/_/g, " ")}
                              {a.date ? ` (${a.date})` : ""}
                            </option>
                          ))
                        )}
                      </select>
                    </div>
                  )}

                  {targetType === "task" && (
                    <div>
                      <label className="text-xs text-muted-foreground block mb-1">
                        Open Task
                      </label>
                      <select
                        value={taskId}
                        onChange={(e) => setTaskId(e.target.value)}
                        className="w-full min-h-[44px] rounded-lg border border-input bg-background px-3 text-sm"
                      >
                        {data.targets.tasks.length === 0 ? (
                          <option value="">No open tasks</option>
                        ) : (
                          data.targets.tasks.map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.title}
                              {t.courseName ? ` (${t.courseName})` : ""}
                            </option>
                          ))
                        )}
                      </select>
                    </div>
                  )}

                  {targetType === "dsa" && (
                    <>
                      <div>
                        <label className="text-xs text-muted-foreground block mb-1">
                          DSA Topic (optional)
                        </label>
                        <select
                          value={dsaTopicId}
                          onChange={(e) => {
                            setDsaTopicId(e.target.value);
                            setDsaProblemId("");
                          }}
                          className="w-full min-h-[44px] rounded-lg border border-input bg-background px-3 text-sm"
                        >
                          <option value="">General DSA Practice</option>
                          {data.targets.dsaTopics.map((t) => (
                            <option key={t.id} value={t.id}>
                              #{t.order} {t.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      {data.targets.dsaProblems.length > 0 && (
                        <div>
                          <label className="text-xs text-muted-foreground block mb-1">
                            Specific Problem (optional)
                          </label>
                          <select
                            value={dsaProblemId}
                            onChange={(e) => setDsaProblemId(e.target.value)}
                            className="w-full min-h-[44px] rounded-lg border border-input bg-background px-3 text-sm"
                          >
                            <option value="">Any problem in topic</option>
                            {data.targets.dsaProblems
                              .filter((p) => !dsaTopicId || p.topicId === dsaTopicId)
                              .map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.title}
                                </option>
                              ))}
                          </select>
                        </div>
                      )}
                    </>
                  )}

                  {targetType === "project" && (
                    <div>
                      <label className="text-xs text-muted-foreground block mb-1">
                        Project
                      </label>
                      <select
                        value={projectId}
                        onChange={(e) => setProjectId(e.target.value)}
                        className="w-full min-h-[44px] rounded-lg border border-input bg-background px-3 text-sm"
                      >
                        {data.targets.projects.length === 0 ? (
                          <option value="">No active projects</option>
                        ) : (
                          data.targets.projects.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                            </option>
                          ))
                        )}
                      </select>
                    </div>
                  )}

                  <div className={targetType === "general" ? "sm:col-span-2" : ""}>
                    <label className="text-xs text-muted-foreground block mb-1">
                      Session label (optional)
                    </label>
                    <input
                      type="text"
                      value={customTitle}
                      onChange={(e) => setCustomTitle(e.target.value)}
                      placeholder="e.g. Chapter 4 trees & recursion"
                      className="w-full min-h-[44px] rounded-lg border border-input bg-background px-3 text-sm"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Right Sidebar: Today's Focus Progress */}
          <div className="space-y-4">
            <div className="rounded-xl border border-border bg-card p-4 space-y-4">
              <div className="flex items-center justify-between">
                <p className="section-label">Today&apos;s Focus</p>
                <span className="text-xs font-mono text-muted-foreground">
                  {data.todaySummary.streakDays}d streak
                </span>
              </div>

              <FocusSemiGauge
                size="sm"
                progress={data.todaySummary.goalPercent / 100}
                valueText={formatMinutesHuman(data.todaySummary.todayMinutes)}
                subText={`${data.todaySummary.goalPercent}% of ${formatMinutesHuman(data.todaySummary.goalMinutes)}`}
              />

              <div className="grid grid-cols-2 gap-2 text-center pt-1">
                <div className="rounded-lg border border-border p-2.5">
                  <div className="text-base font-semibold tabular-nums">
                    {data.todaySummary.todaySessions}
                  </div>
                  <div className="text-[11px] text-muted-foreground">Sessions</div>
                </div>
                <div className="rounded-lg border border-border p-2.5">
                  <div className="text-base font-semibold tabular-nums">
                    {data.todaySummary.pomodoroCompletionRate !== null
                      ? `${data.todaySummary.pomodoroCompletionRate}%`
                      : "—"}
                  </div>
                  <div className="text-[11px] text-muted-foreground">Pomodoro rate</div>
                </div>
              </div>

              {data.todaySummary.topTargetsToday.length > 0 && (
                <div className="border-t border-border pt-3 space-y-2">
                  <p className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider">
                    Worked on today
                  </p>
                  <div className="space-y-1.5">
                    {data.todaySummary.topTargetsToday.map((t, idx) => (
                      <div
                        key={idx}
                        className="flex items-center justify-between gap-2 text-xs"
                      >
                        <span className="truncate text-foreground">{t.label}</span>
                        <span className="font-mono text-muted-foreground shrink-0">
                          {formatMinutesHuman(t.minutes)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="rounded-xl border border-border bg-card p-4 space-y-2">
              <p className="section-label">Quick Links</p>
              <div className="flex flex-col gap-1.5 text-xs">
                <Link
                  href="/tasks"
                  prefetch={false}
                  className="py-1.5 text-muted-foreground hover:text-foreground hover:underline"
                >
                  Pick a task to focus on →
                </Link>
                <Link
                  href="/dsa/problems"
                  prefetch={false}
                  className="py-1.5 text-muted-foreground hover:text-foreground hover:underline"
                >
                  Open DSA problem bank →
                </Link>
                <Link
                  href="/brief"
                  prefetch={false}
                  className="py-1.5 text-muted-foreground hover:text-foreground hover:underline"
                >
                  View Evening Brief recap →
                </Link>
              </div>
            </div>
          </div>
        </div>
      )}

      {tab === "analytics" && (
        <FocusAnalytics
          analytics7d={data.analytics7d}
          analytics30d={data.analytics30d}
          analytics90d={data.analytics90d}
          dailyGoalMinutes={settings.dailyGoalMinutes}
          sessions={data.weeklySessions}
          todayStr={data.todayStr}
        />
      )}

      {tab === "history" && (
        <FocusHistory
          sessions={data.history}
          targets={data.targets}
          todayStr={data.todayStr}
        />
      )}

      {/* Finish & Reflect Dialog */}
      <Dialog open={finishOpen} onOpenChange={setFinishOpen}>
        <DialogContent className="max-w-[calc(100%-2rem)] sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Save Focus Session</DialogTitle>
            <DialogDescription>
              {activeTimer?.title} ·{" "}
              {snapshot
                ? formatMinutesHuman(Math.max(1, Math.round(snapshot.totalWorkSeconds / 60)))
                : ""}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <label className="text-xs text-muted-foreground block mb-1.5">
                How focused were you? (1–5)
              </label>
              <div className="flex gap-1.5">
                {[1, 2, 3, 4, 5].map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setFinishRating(finishRating === r ? null : r)}
                    className={`flex-1 min-h-[44px] rounded-lg border text-xs font-medium transition-colors ${
                      finishRating === r
                        ? "bg-foreground text-background border-foreground"
                        : "border-border text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {r}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="text-xs text-muted-foreground block mb-1">
                Session notes (optional)
              </label>
              <textarea
                rows={3}
                value={finishNotes}
                onChange={(e) => setFinishNotes(e.target.value)}
                placeholder="Key takeaways, blockers, or next step..."
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
              />
            </div>

            {activeTimer?.taskId && (
              <label className="flex items-center gap-2.5 text-sm cursor-pointer min-h-[44px]">
                <input
                  type="checkbox"
                  checked={markTaskDoneOnFinish}
                  onChange={(e) => setMarkTaskDoneOnFinish(e.target.checked)}
                  className="h-4 w-4 rounded border-border"
                />
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-primary" />
                  Also mark task as completed
                </span>
              </label>
            )}
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={saving}
              onClick={() => setFinishOpen(false)}
              className="min-h-[44px]"
            >
              Keep Running
            </Button>
            <Button
              type="button"
              disabled={saving}
              onClick={handleConfirmFinish}
              className="min-h-[44px] gap-1.5"
            >
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              {saving ? "Saving..." : "Save Session"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Switch Active Session Confirmation */}
      <Dialog
        open={Boolean(pendingSwitch)}
        onOpenChange={(o) => !o && setPendingSwitch(null)}
      >
        <DialogContent className="max-w-[calc(100%-2rem)] sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Switch Active Focus Session?</DialogTitle>
            <DialogDescription>
              You currently have an active session for{" "}
              <span className="font-medium text-foreground">
                {activeTimer?.title}
              </span>
              . Start{" "}
              <span className="font-medium text-foreground">
                {pendingSwitch?.title}
              </span>{" "}
              instead?
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex-col sm:flex-row gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setPendingSwitch(null)}
              className="min-h-[44px]"
            >
              Keep Current
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                if (!pendingSwitch) return;
                const next = pendingSwitch;
                setPendingSwitch(null);
                void startTimer({
                  ...next,
                  replaceActive: true,
                  replaceMode: "cancel",
                });
              }}
              className="min-h-[44px]"
            >
              Discard & Switch
            </Button>
            <Button
              type="button"
              onClick={() => {
                if (!pendingSwitch) return;
                const next = pendingSwitch;
                setPendingSwitch(null);
                void startTimer({
                  ...next,
                  replaceActive: true,
                  replaceMode: "complete",
                });
              }}
              className="min-h-[44px]"
            >
              Save & Switch
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Settings Dialog */}
      <Dialog open={settingsOpen} onOpenChange={setSettingsOpen}>
        <DialogContent className="max-w-[calc(100%-2rem)] sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Focus Timer Settings</DialogTitle>
            <DialogDescription>
              Customize Pomodoro intervals and your daily deep-work goal.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveSettings} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs text-muted-foreground block mb-1">
                  Default Mode
                </label>
                <select
                  value={draftSettings.defaultMode}
                  onChange={(e) =>
                    setDraftSettings((s) => ({
                      ...s,
                      defaultMode: e.target.value as FocusModeValue,
                    }))
                  }
                  className="w-full min-h-[44px] rounded-lg border border-input bg-background px-3 text-sm"
                >
                  <option value="pomodoro">Pomodoro</option>
                  <option value="stopwatch">Stopwatch</option>
                </select>
              </div>
              <div>
                <label className="text-xs text-muted-foreground block mb-1">
                  Daily Goal (min)
                </label>
                <input
                  type="number"
                  min={15}
                  max={720}
                  value={draftSettings.dailyGoalMinutes}
                  onChange={(e) =>
                    setDraftSettings((s) => ({
                      ...s,
                      dailyGoalMinutes: Number(e.target.value) || 120,
                    }))
                  }
                  className="w-full min-h-[44px] rounded-lg border border-input bg-background px-3 text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs text-muted-foreground block mb-1">
                  Focus Block (min)
                </label>
                <input
                  type="number"
                  min={5}
                  max={120}
                  value={draftSettings.pomodoroWorkMin}
                  onChange={(e) =>
                    setDraftSettings((s) => ({
                      ...s,
                      pomodoroWorkMin: Number(e.target.value) || 25,
                    }))
                  }
                  className="w-full min-h-[44px] rounded-lg border border-input bg-background px-3 text-sm"
                />
              </div>
              <div>
                <label className="text-xs text-muted-foreground block mb-1">
                  Short Break (min)
                </label>
                <input
                  type="number"
                  min={1}
                  max={45}
                  value={draftSettings.shortBreakMin}
                  onChange={(e) =>
                    setDraftSettings((s) => ({
                      ...s,
                      shortBreakMin: Number(e.target.value) || 5,
                    }))
                  }
                  className="w-full min-h-[44px] rounded-lg border border-input bg-background px-3 text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs text-muted-foreground block mb-1">
                  Long Break (min)
                </label>
                <input
                  type="number"
                  min={5}
                  max={90}
                  value={draftSettings.longBreakMin}
                  onChange={(e) =>
                    setDraftSettings((s) => ({
                      ...s,
                      longBreakMin: Number(e.target.value) || 15,
                    }))
                  }
                  className="w-full min-h-[44px] rounded-lg border border-input bg-background px-3 text-sm"
                />
              </div>
              <div>
                <label className="text-xs text-muted-foreground block mb-1">
                  Cycles / Long Break
                </label>
                <input
                  type="number"
                  min={1}
                  max={8}
                  value={draftSettings.cyclesBeforeLongBreak}
                  onChange={(e) =>
                    setDraftSettings((s) => ({
                      ...s,
                      cyclesBeforeLongBreak: Number(e.target.value) || 4,
                    }))
                  }
                  className="w-full min-h-[44px] rounded-lg border border-input bg-background px-3 text-sm"
                />
              </div>
            </div>

            <div className="space-y-2 pt-1">
              <label className="flex items-center justify-between text-sm min-h-[40px]">
                <span>Auto-start break / next block</span>
                <input
                  type="checkbox"
                  checked={draftSettings.autoStartBreaks}
                  onChange={(e) =>
                    setDraftSettings((s) => ({
                      ...s,
                      autoStartBreaks: e.target.checked,
                    }))
                  }
                  className="h-4 w-4"
                />
              </label>
              <label className="flex items-center justify-between text-sm min-h-[40px]">
                <span>Sound chime on completion</span>
                <input
                  type="checkbox"
                  checked={draftSettings.soundEnabled}
                  onChange={(e) =>
                    setDraftSettings((s) => ({
                      ...s,
                      soundEnabled: e.target.checked,
                    }))
                  }
                  className="h-4 w-4"
                />
              </label>
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setSettingsOpen(false)}
                className="min-h-[44px]"
              >
                Cancel
              </Button>
              <Button type="submit" disabled={saving} className="min-h-[44px] gap-1.5">
                {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                {saving ? "Saving..." : "Save Settings"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
