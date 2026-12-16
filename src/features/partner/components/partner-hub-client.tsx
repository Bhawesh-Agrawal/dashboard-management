"use client";

import { useState } from "react";
import {
  BarChart3,
  CalendarDays,
  Home,
  Plus,
  Settings,
  Timer,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { usePartnerSync } from "../lib/use-partner-sync";
import type { PartnerBundle, PartnerRoutineItem, PartnerTaskItem } from "../types";
import { PartnerAvatar } from "./partner-avatar";
import { PartnerCalendarView } from "./partner-calendar-view";
import { PartnerFocusView } from "./partner-focus-view";
import { PartnerHomeView } from "./partner-home-view";
import { PartnerRoutineDetailView } from "./partner-routine-detail-view";
import {
  PartnerQuickCreateSheet,
  type QuickCreateKind,
} from "./partner-quick-create-sheet";
import { PartnerSettingsView } from "./partner-settings-view";
import { PartnerStatsView } from "./partner-stats-view";

type HubTab = "today" | "calendar" | "focus" | "stats" | "settings";

export function PartnerHubClient({
  initialBundle,
}: {
  initialBundle: PartnerBundle;
}) {
  const sync = usePartnerSync(initialBundle);
  const [tab, setTab] = useState<HubTab>("today");
  const [preselectedTaskId, setPreselectedTaskId] = useState<string | null>(null);
  const [preselectedRoutineId, setPreselectedRoutineId] = useState<string | null>(null);
  const [selectedRoutineDetailId, setSelectedRoutineDetailId] = useState<string | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [createKind, setCreateKind] = useState<QuickCreateKind>("todo");
  const [createDate, setCreateDate] = useState<string | null>(null);
  const [createHour, setCreateHour] = useState<string | null>(null);
  const [editingTask, setEditingTask] = useState<PartnerTaskItem | null>(null);
  const [editingRoutine, setEditingRoutine] = useState<PartnerRoutineItem | null>(null);

  const openCreate = (opts?: {
    kind?: QuickCreateKind;
    dateStr?: string | null;
    hourStr?: string | null;
  }) => {
    setEditingTask(null);
    setEditingRoutine(null);
    setCreateKind(opts?.kind ?? "todo");
    setCreateDate(opts?.dateStr ?? null);
    setCreateHour(opts?.hourStr ?? null);
    setCreateOpen(true);
  };

  const openEditTask = (task: PartnerTaskItem) => {
    setEditingRoutine(null);
    setEditingTask(task);
    setCreateOpen(true);
  };

  const openEditRoutine = (routine: PartnerRoutineItem) => {
    setEditingTask(null);
    setEditingRoutine(routine);
    setCreateOpen(true);
  };

  return (
    <div className="space-y-5 partner-theme">
      {/* Unified Header */}
      <div className="rounded-3xl bg-[#EFEAE1] dark:bg-[#271E19] p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex -space-x-2">
            <PartnerAvatar
              name={sync.activeProfile.displayName}
              avatarUrl={sync.activeProfile.avatarUrl}
              color={sync.activeProfile.identityColor}
              size="md"
            />
            <PartnerAvatar
              name={sync.otherProfile.displayName}
              avatarUrl={sync.otherProfile.avatarUrl}
              color={sync.otherProfile.identityColor}
              size="md"
              isLive={Boolean(sync.livePartnerSession)}
            />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-bold partner-serif">
              Partner Space
            </h1>
            <p className="text-xs font-medium text-muted-foreground">
              {sync.activeProfile.displayName} &amp; {sync.otherProfile.displayName} · Synced live
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => openCreate({ kind: "todo" })}
          className="inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-bold espresso-pill transition-transform active:scale-95 touch-manipulation"
        >
          <Plus className="h-4 w-4" />
          <span>New Item</span>
        </button>
      </div>

      {/* Single-Page Sub-Navigation */}
      <div
        className="rounded-full bg-[#EFEAE1] dark:bg-[#271E19] flex items-center gap-1 overflow-x-auto p-1.5"
        role="tablist"
        aria-label="Partner space sections"
      >
        {[
          { id: "today" as const, label: "Today", icon: Home },
          { id: "calendar" as const, label: "Calendar", icon: CalendarDays },
          {
            id: "focus" as const,
            label: "Pomodoro",
            icon: Timer,
            live: Boolean(sync.livePartnerSession),
          },
          { id: "stats" as const, label: "Compare & Stats", icon: BarChart3 },
          { id: "settings" as const, label: "Profile & Pair", icon: Settings },
        ].map((item) => {
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                setSelectedRoutineDetailId(null);
                setTab(item.id);
              }}
              className={cn(
                "relative flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-bold whitespace-nowrap transition-all touch-manipulation",
                active
                  ? "bg-[#432E22] text-[#FAF8F4] dark:bg-[#E7DDD0] dark:text-[#231B16] shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <item.icon className="h-3.5 w-3.5" />
              <span>{item.label}</span>
              {item.live && (
                <span
                  className="h-2 w-2 rounded-full animate-pulse"
                  style={{ backgroundColor: "#10B981" }}
                />
              )}
            </button>
          );
        })}
      </div>

      {/* Active Section */}
      {tab === "today" && selectedRoutineDetailId ? (
        (() => {
          const detailRoutine = sync.routines.find((r) => r.id === selectedRoutineDetailId);
          if (!detailRoutine) {
            return (
              <div className="rounded-3xl bg-[#EFEAE1] dark:bg-[#271E19] p-6 text-center space-y-2">
                <p className="text-sm font-bold">Item not found</p>
                <button
                  type="button"
                  onClick={() => setSelectedRoutineDetailId(null)}
                  className="rounded-full px-4 py-1.5 text-xs font-bold espresso-pill"
                >
                  Back to Today
                </button>
              </div>
            );
          }
          return (
            <PartnerRoutineDetailView
              routine={detailRoutine}
              activeProfile={sync.activeProfile}
              otherProfile={sync.otherProfile}
              routineCompletions={sync.routineCompletions}
              focusSessions={sync.focusSessions}
              onBack={() => setSelectedRoutineDetailId(null)}
              onToggleCompletion={sync.togglePartnerRoutineCompletion}
              onStartFocus={(r) => {
                setPreselectedTaskId(null);
                setPreselectedRoutineId(r.id);
                setSelectedRoutineDetailId(null);
                setTab("focus");
              }}
              onEdit={openEditRoutine}
              onToggleShare={(id, nextShare) =>
                sync.updatePartnerRoutine(id, { shareWithPartner: nextShare })
              }
              onDelete={sync.deletePartnerRoutine}
              onCheer={(type, id) =>
                sync.sendReaction({ targetType: type, targetId: id, emoji: "👏" }).then(() => {})
              }
            />
          );
        })()
      ) : tab === "today" && (
        <PartnerHomeView
          activeProfile={sync.activeProfile}
          otherProfile={sync.otherProfile}
          partnerConnected={sync.partnerConnected}
          tasks={sync.tasks}
          routines={sync.routines}
          routineCompletions={sync.routineCompletions}
          focusSessions={sync.focusSessions}
          dsaActivity={sync.dsaActivity}
          livePartnerSession={sync.livePartnerSession}
          onToggleTask={sync.togglePartnerTask}
          onToggleTaskShare={(id, nextShare) =>
            sync.updatePartnerTask(id, { shareWithPartner: nextShare })
          }
          onDeleteTask={sync.deletePartnerTask}
          onEditTask={openEditTask}
          onToggleRoutine={sync.togglePartnerRoutineCompletion}
          onDeleteRoutine={sync.deletePartnerRoutine}
          onEditRoutine={openEditRoutine}
          onStartFocusTask={(task) => {
            setPreselectedRoutineId(null);
            setPreselectedTaskId(task.id);
            setTab("focus");
          }}
          onStartFocusRoutine={(routine) => {
            setPreselectedTaskId(null);
            setPreselectedRoutineId(routine.id);
            setTab("focus");
          }}
          onOpenRoutineDetail={(routine) => {
            setSelectedRoutineDetailId(routine.id);
          }}
          onCheer={(type, id) =>
            sync.sendReaction({ targetType: type, targetId: id, emoji: "👏" }).then(() => {})
          }
          onOpenCreate={(kind) => openCreate({ kind })}
          onOpenFocusPage={() => setTab("focus")}
          onOpenSettings={() => setTab("settings")}
        />
      )}

      {tab === "calendar" && (
        <PartnerCalendarView
          activeProfile={sync.activeProfile}
          otherProfile={sync.otherProfile}
          tasks={sync.tasks}
          routines={sync.routines}
          routineCompletions={sync.routineCompletions}
          onToggleTask={sync.togglePartnerTask}
          onDeleteTask={sync.deletePartnerTask}
          onEditTask={openEditTask}
          onToggleRoutine={sync.togglePartnerRoutineCompletion}
          onEditRoutine={openEditRoutine}
          onStartFocusTask={(task) => {
            setPreselectedTaskId(task.id);
            setTab("focus");
          }}
          onCheer={(type, id) =>
            sync.sendReaction({ targetType: type, targetId: id, emoji: "👏" }).then(() => {})
          }
          onOpenCreateAtSlot={(dateStr, hourStr) =>
            openCreate({ kind: "todo", dateStr, hourStr })
          }
        />
      )}

      {tab === "focus" && (
        <PartnerFocusView
          activeProfile={sync.activeProfile}
          otherProfile={sync.otherProfile}
          tasks={sync.tasks}
          routines={sync.routines}
          focusSessions={sync.focusSessions}
          myActiveSession={sync.myActiveFocusSession}
          livePartnerSession={sync.livePartnerSession}
          preselectedTaskId={preselectedTaskId}
          preselectedRoutineId={preselectedRoutineId}
          onFocusAction={sync.runFocusAction}
          onCheer={(type, id) =>
            sync.sendReaction({ targetType: type, targetId: id, emoji: "👏" }).then(() => {})
          }
        />
      )}

      {tab === "stats" && (
        <PartnerStatsView
          activeProfile={sync.activeProfile}
          otherProfile={sync.otherProfile}
          partnerConnected={sync.partnerConnected}
          tasks={sync.tasks}
          routines={sync.routines}
          routineCompletions={sync.routineCompletions}
          focusSessions={sync.focusSessions}
          dsaActivity={sync.dsaActivity}
          onOpenSettings={() => setTab("settings")}
          onCheer={(type, id) =>
            sync.sendReaction({ targetType: type, targetId: id, emoji: "👏" }).then(() => {})
          }
        />
      )}

      {tab === "settings" && (
        <PartnerSettingsView
          activeProfile={sync.activeProfile}
          otherProfile={sync.otherProfile}
          partnerConnected={sync.partnerConnected}
          initialInviteCode={sync.inviteCode}
          onUpdateProfile={sync.updateProfileSettings}
        />
      )}

      <PartnerQuickCreateSheet
        open={createOpen}
        onClose={() => {
          setCreateOpen(false);
          setEditingTask(null);
          setEditingRoutine(null);
        }}
        timezone={sync.activeProfile.timezone}
        initialKind={createKind}
        initialDate={createDate}
        initialHour={createHour}
        editingTask={editingTask}
        editingRoutine={editingRoutine}
        onCreateTask={sync.createPartnerTask}
        onUpdateTask={sync.updatePartnerTask}
        onCreateRoutine={sync.createPartnerRoutine}
        onUpdateRoutine={sync.updatePartnerRoutine}
      />
    </div>
  );
}
