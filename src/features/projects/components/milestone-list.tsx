"use client";

import { toggleMilestoneDone, deleteMilestone } from "@/features/projects/lib/actions";
import { Loader2, Pencil, Check } from "lucide-react";
import { useState, useOptimistic, useTransition } from "react";
import { toast } from "sonner";
import { updateMilestone } from "@/features/projects/lib/actions";
import { upsertLocalMilestone, deleteLocalMilestone } from "@/lib/sync/local-mutations";

type MilestoneData = {
  id: string;
  name: string;
  weight: number;
  isDone: boolean;
  projectId: string;
};

export function MilestoneList({
  milestones,
  projectId,
}: {
  milestones: MilestoneData[];
  projectId: string;
}) {
  if (milestones.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        No milestones yet. Add one to track progress.
      </p>
    );
  }

  return (
    <div className="space-y-0.5">
      {milestones.map((m) => (
        <MilestoneRow key={m.id} milestone={m} projectId={projectId} />
      ))}
    </div>
  );
}

function MilestoneRow({
  milestone,
  projectId,
}: {
  milestone: MilestoneData;
  projectId: string;
}) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(milestone.name);
  const [weight, setWeight] = useState(milestone.weight);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [, startTransition] = useTransition();
  const [optimisticDone, updateOptimisticDone] = useOptimistic(
    milestone.isDone,
    (_, next: boolean) => next
  );

  async function handleSave() {
    if (saving) return;
    setSaving(true);
    try {
      const updated = await updateMilestone(milestone.id, { name, weight }, projectId);
      if (updated?.id) {
        await upsertLocalMilestone(updated);
      }
      setEditing(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update milestone");
    } finally {
      setSaving(false);
    }
  }

  if (editing) {
    return (
      <div className="list-row items-center gap-2">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="flex-1 h-8 rounded border border-input bg-background px-2 text-sm"
        />
        <input
          type="number"
          value={weight}
          onChange={(e) => setWeight(parseInt(e.target.value) || 0)}
          className="w-16 h-8 rounded border border-input bg-background px-2 text-sm text-center"
          min={1}
          max={100}
        />
        <span className="text-xs text-muted-foreground">%</span>
        <button
          disabled={saving}
          onClick={() => void handleSave()}
          className="text-xs text-primary hover:underline disabled:opacity-50"
        >
          {saving ? "Saving..." : "Save"}
        </button>
        <button
          onClick={() => setEditing(false)}
          className="text-xs text-muted-foreground hover:underline"
        >
          Cancel
        </button>
      </div>
    );
  }

  return (
    <div className="list-row items-center group">
      <button
        onClick={() => {
          startTransition(async () => {
            const prevDone = optimisticDone;
            const nextDone = !prevDone;
            updateOptimisticDone(nextDone);
            try {
              await toggleMilestoneDone(milestone.id, projectId);
              await upsertLocalMilestone({ ...milestone, isDone: nextDone });
            } catch (err) {
              updateOptimisticDone(prevDone);
              toast.error(err instanceof Error ? err.message : "Could not update milestone");
            }
          });
        }}
        className={`shrink-0 h-4 w-4 rounded border transition-colors touch-manipulation flex items-center justify-center ${
          optimisticDone
            ? "bg-primary border-primary text-primary-foreground"
            : "border-border"
        }`}
      >
        {optimisticDone && <Check className="h-3 w-3" />}
      </button>

      <span
        className={`flex-1 text-sm ${
          optimisticDone ? "line-through text-muted-foreground" : ""
        }`}
      >
        {milestone.name}
      </span>

      <span className="text-xs text-muted-foreground">{milestone.weight}%</span>

      <div className="opacity-0 group-hover:opacity-100 transition-opacity flex items-center gap-1">
        <button
          onClick={() => setEditing(true)}
          className="p-1 rounded hover:bg-accent transition-colors"
        >
          <Pencil className="h-3 w-3 text-muted-foreground" />
        </button>
        <button
          type="button"
          disabled={deleting}
          onClick={async () => {
            if (deleting) return;
            setDeleting(true);
            try {
              await deleteMilestone(milestone.id, projectId);
              await deleteLocalMilestone(milestone.id);
            } catch (err) {
              toast.error(err instanceof Error ? err.message : "Could not delete milestone");
            } finally {
              setDeleting(false);
            }
          }}
          aria-label="Delete milestone"
          className="p-1 rounded hover:bg-accent transition-colors text-destructive disabled:opacity-50"
        >
          {deleting ? <Loader2 className="h-3 w-3 animate-spin" /> : "×"}
        </button>
      </div>
    </div>
  );
}
