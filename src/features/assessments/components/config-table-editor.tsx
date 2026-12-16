"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, RotateCcw, Trash2 } from "lucide-react";
import {
  DEFAULT_ATTENDANCE_MARKS_CONFIG,
  DEFAULT_GRADING_CONFIG,
  FOUR_POINT_GRADING_CONFIG,
} from "@/lib/constants";
import {
  resetAttendanceToDefaults,
  resetGradingToDefaults,
  resetSemesterAttendanceMarksConfig,
  resetSemesterGradingConfig,
  updateAttendanceMarksConfig,
  updateGradingConfig,
  updateSemesterAttendanceMarksConfig,
  updateSemesterGradingConfig,
} from "@/features/settings/lib/actions";
import { syncDexieAfterServerAction } from "@/lib/sync/local-mutations";

export interface GradingTierRow {
  minPercent: number;
  gradePoint: number;
}

export interface AttendanceTierRow {
  minPercent: number;
  marks: number;
}

interface GenericTierRow {
  minPercent: number;
  value: number;
}

function sortDescending(rows: GenericTierRow[]): GenericTierRow[] {
  return [...rows]
    .map((r) => ({ minPercent: r.minPercent, value: r.value }))
    .sort((a, b) => b.minPercent - a.minPercent);
}

interface PresetOption {
  label: string;
  rows: GenericTierRow[];
}

function TierConfigEditor({
  scope,
  targetId,
  initialRows,
  fallbackRows,
  hasCustomOverride = false,
  customOverrideCourseCount = 0,
  valueLabel,
  maxValue,
  description,
  saveLabel,
  savedMessage,
  presets,
  onSaveRows,
  onResetRows,
  onSaved,
}: {
  scope: "semester" | "course";
  targetId: string;
  initialRows: GenericTierRow[];
  fallbackRows: GenericTierRow[];
  hasCustomOverride?: boolean;
  customOverrideCourseCount?: number;
  valueLabel: string;
  maxValue: number;
  description: string;
  saveLabel: string;
  savedMessage: string;
  presets?: PresetOption[];
  onSaveRows: (rows: GenericTierRow[], clearOverrides: boolean) => Promise<void>;
  onResetRows: () => Promise<void>;
  onSaved?: () => void;
}) {
  const router = useRouter();
  const resolvedFallback = sortDescending(fallbackRows);

  const [rows, setRows] = useState<GenericTierRow[]>(() =>
    initialRows.length > 0 ? sortDescending(initialRows) : resolvedFallback
  );
  const [clearOverrides, setClearOverrides] = useState(true);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function updateRow(index: number, field: "minPercent" | "value", raw: number) {
    const next = [...rows];
    const clamped =
      field === "minPercent"
        ? Math.max(0, Math.min(100, Number.isFinite(raw) ? raw : 0))
        : Math.max(0, Math.min(maxValue, Math.round(Number.isFinite(raw) ? raw : 0)));
    next[index] = { ...next[index], [field]: clamped };
    setRows(next);
    setStatus(null);
    setError(null);
  }

  function addRow() {
    setRows([...rows, { minPercent: 0, value: 0 }]);
    setStatus(null);
  }

  function removeRow(index: number) {
    if (rows.length <= 1) return;
    setRows(rows.filter((_, idx) => idx !== index));
    setStatus(null);
  }

  async function handleSave() {
    setSaving(true);
    setStatus(null);
    setError(null);
    try {
      const sorted = sortDescending(rows);
      await onSaveRows(sorted, clearOverrides);
      setRows(sorted);
      setStatus(savedMessage);
      syncDexieAfterServerAction();
      router.refresh();
      onSaved?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save changes");
    } finally {
      setSaving(false);
    }
  }

  async function handleReset() {
    setSaving(true);
    setStatus(null);
    setError(null);
    try {
      await onResetRows();
      setRows(resolvedFallback);
      setStatus(
        scope === "semester"
          ? "Reset semester to built-in default"
          : "Switched to semester default"
      );
      syncDexieAfterServerAction();
      router.refresh();
      onSaved?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to reset");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">{description}</p>
        {presets && presets.length > 0 && (
          <div className="flex items-center gap-1.5">
            {presets.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => {
                  setRows(sortDescending(preset.rows));
                  setStatus(null);
                  setError(null);
                }}
                className="rounded border border-border px-2 py-1 text-[0.7rem] text-muted-foreground hover:bg-accent hover:text-foreground transition-colors"
              >
                {preset.label}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="border border-border rounded-md overflow-hidden">
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-muted">
              <th className="text-left px-3 py-2 section-label">Min %</th>
              <th className="text-left px-3 py-2 section-label">{valueLabel}</th>
              <th className="w-10 px-2 py-2" />
            </tr>
          </thead>
          <tbody>
            {rows.map((row, idx) => (
              <tr key={idx} className="border-t border-border">
                <td className="px-3 py-1.5">
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="0.5"
                    aria-label={`Minimum percentage tier ${idx + 1}`}
                    value={row.minPercent}
                    onChange={(e) =>
                      updateRow(idx, "minPercent", parseFloat(e.target.value))
                    }
                    className="h-8 w-24 rounded border border-input bg-background px-2 text-sm"
                  />
                </td>
                <td className="px-3 py-1.5">
                  <input
                    type="number"
                    min="0"
                    max={maxValue}
                    step="1"
                    aria-label={`${valueLabel} tier ${idx + 1}`}
                    value={row.value}
                    onChange={(e) =>
                      updateRow(idx, "value", parseInt(e.target.value, 10))
                    }
                    className="h-8 w-24 rounded border border-input bg-background px-2 text-sm"
                  />
                </td>
                <td className="px-2 py-1.5 text-right">
                  <button
                    type="button"
                    onClick={() => removeRow(idx)}
                    disabled={rows.length <= 1}
                    aria-label="Remove tier"
                    className="p-1 text-muted-foreground hover:text-destructive disabled:opacity-30 transition-colors"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={addRow}
          className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors"
        >
          <Plus className="h-3.5 w-3.5" />
          Add tier
        </button>
        <span className="text-[0.7rem] text-muted-foreground">
          Highest matching Min % wins
        </span>
      </div>

      {scope === "semester" && (
        <label className="flex items-start gap-2 rounded-md border border-border bg-muted/40 px-3 py-2 text-xs text-foreground cursor-pointer">
          <input
            type="checkbox"
            checked={clearOverrides}
            onChange={(e) => setClearOverrides(e.target.checked)}
            className="mt-0.5 rounded border-input"
          />
          <span>
            Apply to all subjects in this semester
            {customOverrideCourseCount > 0
              ? ` (replaces ${customOverrideCourseCount} custom subject override${customOverrideCourseCount === 1 ? "" : "s"})`
              : " (clears any older per-subject copies)"}
          </span>
        </label>
      )}

      {status && <p className="text-xs text-primary font-medium">{status}</p>}
      {error && <p className="text-xs text-destructive font-medium">{error}</p>}

      <div className="flex flex-wrap items-center gap-2 pt-1">
        <button
          type="button"
          onClick={handleSave}
          disabled={saving || !targetId}
          className="inline-flex h-9 items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
        >
          {saving ? "Saving..." : saveLabel}
        </button>
        <button
          type="button"
          onClick={handleReset}
          disabled={saving || !targetId || (scope === "course" && !hasCustomOverride)}
          className="inline-flex h-9 items-center justify-center gap-1.5 rounded-md border border-border px-3 text-sm font-medium hover:bg-accent disabled:opacity-50"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          {scope === "semester" ? "Reset to Built-in Default" : "Use Semester Default"}
        </button>
      </div>
    </div>
  );
}

export function GradingConfigEditorForm({
  scope,
  targetId,
  initialConfig,
  fallbackConfig,
  hasCustomOverride = false,
  customOverrideCourseCount = 0,
  onSaved,
}: {
  scope: "semester" | "course";
  targetId: string;
  initialConfig: GradingTierRow[];
  fallbackConfig?: GradingTierRow[];
  hasCustomOverride?: boolean;
  customOverrideCourseCount?: number;
  onSaved?: () => void;
}) {
  const toGeneric = (rows: GradingTierRow[]): GenericTierRow[] =>
    rows.map((r) => ({ minPercent: r.minPercent, value: r.gradePoint }));
  const fromGeneric = (rows: GenericTierRow[]): GradingTierRow[] =>
    rows.map((r) => ({ minPercent: r.minPercent, gradePoint: r.value }));

  const fallback =
    fallbackConfig && fallbackConfig.length > 0
      ? fallbackConfig
      : DEFAULT_GRADING_CONFIG.map((c) => ({ ...c }));

  const description =
    scope === "semester"
      ? "Applies to all subjects in this semester unless a subject sets its own override."
      : hasCustomOverride
        ? "This subject uses a custom grading table."
        : "Currently inheriting from the semester grading table. Saving here creates a subject-only override.";

  const genericInitial = toGeneric(initialConfig);
  const genericFallback = toGeneric(fallback);

  return (
    <TierConfigEditor
      key={`${targetId}:${JSON.stringify(genericInitial)}:${JSON.stringify(genericFallback)}`}
      scope={scope}
      targetId={targetId}
      initialRows={genericInitial}
      fallbackRows={genericFallback}
      hasCustomOverride={hasCustomOverride}
      customOverrideCourseCount={customOverrideCourseCount}
      valueLabel="Grade Point"
      maxValue={10}
      description={description}
      saveLabel="Save Grading Table"
      savedMessage={
        scope === "semester"
          ? "Semester grading table saved"
          : "Subject grading table saved"
      }
      presets={[
        {
          label: "10-pt preset",
          rows: DEFAULT_GRADING_CONFIG.map((c) => ({
            minPercent: c.minPercent,
            value: c.gradePoint,
          })),
        },
        {
          label: "4-pt preset",
          rows: FOUR_POINT_GRADING_CONFIG.map((c) => ({
            minPercent: c.minPercent,
            value: c.gradePoint,
          })),
        },
      ]}
      onSaveRows={async (rows, clearOverrides) => {
        const mapped = fromGeneric(rows);
        if (scope === "semester") {
          await updateSemesterGradingConfig(targetId, mapped, {
            clearCourseOverrides: clearOverrides,
          });
        } else {
          await updateGradingConfig(targetId, mapped);
        }
      }}
      onResetRows={async () => {
        if (scope === "semester") {
          await resetSemesterGradingConfig(targetId);
        } else {
          await resetGradingToDefaults(targetId);
        }
      }}
      onSaved={onSaved}
    />
  );
}

export function AttendanceConfigEditorForm({
  scope,
  targetId,
  initialConfig,
  fallbackConfig,
  hasCustomOverride = false,
  customOverrideCourseCount = 0,
  onSaved,
}: {
  scope: "semester" | "course";
  targetId: string;
  initialConfig: AttendanceTierRow[];
  fallbackConfig?: AttendanceTierRow[];
  hasCustomOverride?: boolean;
  customOverrideCourseCount?: number;
  onSaved?: () => void;
}) {
  const toGeneric = (rows: AttendanceTierRow[]): GenericTierRow[] =>
    rows.map((r) => ({ minPercent: r.minPercent, value: r.marks }));
  const fromGeneric = (rows: GenericTierRow[]): AttendanceTierRow[] =>
    rows.map((r) => ({ minPercent: r.minPercent, marks: r.value }));

  const fallback =
    fallbackConfig && fallbackConfig.length > 0
      ? fallbackConfig
      : DEFAULT_ATTENDANCE_MARKS_CONFIG.map((c) => ({ ...c }));

  const description =
    scope === "semester"
      ? "Converts attendance % into marks out of 5 for all subjects in this semester unless overridden."
      : hasCustomOverride
        ? "This subject uses a custom attendance marks table."
        : "Inheriting from semester attendance marks table. Saving here creates a subject-only override.";

  const genericInitial = toGeneric(initialConfig);
  const genericFallback = toGeneric(fallback);

  return (
    <TierConfigEditor
      key={`${targetId}:${JSON.stringify(genericInitial)}:${JSON.stringify(genericFallback)}`}
      scope={scope}
      targetId={targetId}
      initialRows={genericInitial}
      fallbackRows={genericFallback}
      hasCustomOverride={hasCustomOverride}
      customOverrideCourseCount={customOverrideCourseCount}
      valueLabel="Marks (out of 5)"
      maxValue={5}
      description={description}
      saveLabel="Save Attendance Marks"
      savedMessage={
        scope === "semester"
          ? "Semester attendance marks saved"
          : "Subject attendance marks saved"
      }
      onSaveRows={async (rows, clearOverrides) => {
        const mapped = fromGeneric(rows);
        if (scope === "semester") {
          await updateSemesterAttendanceMarksConfig(targetId, mapped, {
            clearCourseOverrides: clearOverrides,
          });
        } else {
          await updateAttendanceMarksConfig(targetId, mapped);
        }
      }}
      onResetRows={async () => {
        if (scope === "semester") {
          await resetSemesterAttendanceMarksConfig(targetId);
        } else {
          await resetAttendanceToDefaults(targetId);
        }
      }}
      onSaved={onSaved}
    />
  );
}
