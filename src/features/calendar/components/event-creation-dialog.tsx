"use client";

import { useState, useEffect, useRef } from "react";
import { useCreateEvent, useUpdateEvent } from "@/lib/sync/hooks";
import { X, CalendarDays, Clock, MapPin, Repeat, Calendar } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  instantToLocalWallTime,
  localWallTimeToInstant,
} from "@/lib/timezone";
import { toDateStr } from "@/features/calendar/lib/date-utils";
import {
  DEFAULT_DURATION_MINUTES,
  addMinutesToWallTime,
  diffWallTimeMinutes,
  ensureWallEndNotBeforeStart,
  formatDurationLabel,
  isValidWallTime,
  matchDurationPreset,
  recomputeWallEndForStartChange,
} from "@/lib/time-range";
import { DurationPresetPicker } from "@/components/shared/duration-preset-picker";
import {
  attachTravelMetadataToEventAction,
  getDocumentLibraryChoicesAction,
  getEventTravelMetadataAction,
  updateEventTravelMetadataAction,
  type DocumentLibraryChoice,
} from "@/features/briefs/lib/travel";

export interface EditableCalendarEvent {
  id: string;
  title: string;
  dateTime: string;
  endTime?: string | null;
  location?: string | null;
  notes?: string | null;
  recurrenceRule?: string | null;
  recurrenceEnd?: string | null;
}

interface EventFormData {
  title: string;
  dateTime: string;
  endTime: string;
  location: string;
  notes: string;
  recurrence: "none" | "weekly" | "biweekly" | "monthly" | "custom";
  customRecurrence: string;
  recurrenceEnd: string;
}

interface EventCreationDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  selectedDate?: Date;
  userTimezone?: string;
  eventToEdit?: EditableCalendarEvent | null;
}

const RECURRENCE_OPTIONS = [
  { value: "none", label: "No repeat" },
  { value: "weekly", label: "Every week" },
  { value: "biweekly", label: "Every 2 weeks" },
  { value: "monthly", label: "Every month" },
  { value: "custom", label: "Custom..." },
];

const DAYS_OF_WEEK = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];

function wallTimeToIso(localDateTime: string, timeZone?: string): string {
  if (timeZone) {
    return localWallTimeToInstant(localDateTime, timeZone).toISOString();
  }
  return new Date(localDateTime).toISOString();
}

function isoToWallTime(iso: string, timeZone?: string): string {
  if (timeZone) {
    return instantToLocalWallTime(iso, timeZone);
  }
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function parseRecurrenceRule(rule?: string | null): {
  recurrence: EventFormData["recurrence"];
  customRecurrence: string;
} {
  if (!rule) {
    return { recurrence: "none", customRecurrence: "FREQ=WEEKLY;BYDAY=MO" };
  }
  if (/^FREQ=WEEKLY;BYDAY=[A-Z]{2}$/.test(rule)) {
    return { recurrence: "weekly", customRecurrence: "FREQ=WEEKLY;BYDAY=MO" };
  }
  if (/^FREQ=WEEKLY;INTERVAL=2;BYDAY=[A-Z]{2}$/.test(rule)) {
    return { recurrence: "biweekly", customRecurrence: "FREQ=WEEKLY;BYDAY=MO" };
  }
  if (/^FREQ=MONTHLY;BYMONTHDAY=\d+$/.test(rule)) {
    return { recurrence: "monthly", customRecurrence: "FREQ=WEEKLY;BYDAY=MO" };
  }
  return { recurrence: "custom", customRecurrence: rule };
}

export function EventCreationDialog({
  open,
  onOpenChange,
  selectedDate,
  userTimezone,
  eventToEdit,
}: EventCreationDialogProps) {
  const createEvent = useCreateEvent();
  const updateEvent = useUpdateEvent();
  const isEditMode = Boolean(eventToEdit);
  const [loading, setLoading] = useState(false);
  const [isTravel, setIsTravel] = useState(false);
  const [docChoices, setDocChoices] = useState<DocumentLibraryChoice[]>([]);
  const [selectedNoteIds, setSelectedNoteIds] = useState<string[]>([]);
  const [travelLoaded, setTravelLoaded] = useState(false);
  const [selectedDuration, setSelectedDuration] = useState<number | null>(
    DEFAULT_DURATION_MINUTES
  );
  const [endTimeError, setEndTimeError] = useState<string | null>(null);
  const endInputRef = useRef<HTMLInputElement>(null);
  const [formData, setFormData] = useState<EventFormData>({
    title: "",
    dateTime: "",
    endTime: "",
    location: "",
    notes: "",
    recurrence: "none",
    customRecurrence: "FREQ=WEEKLY;BYDAY=MO",
    recurrenceEnd: "",
  });

  // Populate form when dialog opens (edit mode vs create mode)
  useEffect(() => {
    if (!open) return;

    if (eventToEdit) {
      const startWall = isoToWallTime(eventToEdit.dateTime, userTimezone);
      const endWall = eventToEdit.endTime
        ? isoToWallTime(eventToEdit.endTime, userTimezone)
        : "";
      const { recurrence, customRecurrence } = parseRecurrenceRule(
        eventToEdit.recurrenceRule
      );
      const recurrenceEnd = eventToEdit.recurrenceEnd
        ? isoToWallTime(eventToEdit.recurrenceEnd, userTimezone).slice(0, 10)
        : "";

      const matched = matchDurationPreset(
        diffWallTimeMinutes(startWall, endWall)
      );
      setSelectedDuration(matched === "custom" ? null : matched);
      setEndTimeError(null);
      setFormData({
        title: eventToEdit.title,
        dateTime: startWall,
        endTime: endWall,
        location: eventToEdit.location ?? "",
        notes: eventToEdit.notes ?? "",
        recurrence,
        customRecurrence,
        recurrenceEnd,
      });
      setTravelLoaded(false);
      let active = true;
      void Promise.all([
        getEventTravelMetadataAction(eventToEdit.id),
        getDocumentLibraryChoicesAction(),
      ])
        .then(([meta, choices]) => {
          if (!active) return;
          setIsTravel(meta.isTravel);
          setSelectedNoteIds(meta.noteIds);
          setDocChoices(choices);
          setTravelLoaded(true);
        })
        .catch(() => {
          if (!active) return;
          setTravelLoaded(false);
        });
      return () => {
        active = false;
      };
    }

    const now = selectedDate || new Date();
    const dateStr = toDateStr(now);
    const defaultStart = `${dateStr}T09:00`;
    setIsTravel(false);
    setSelectedNoteIds([]);
    setTravelLoaded(false);
    setSelectedDuration(DEFAULT_DURATION_MINUTES);
    setEndTimeError(null);
    setFormData({
      title: "",
      dateTime: defaultStart,
      endTime: addMinutesToWallTime(defaultStart, DEFAULT_DURATION_MINUTES),
      location: "",
      notes: "",
      recurrence: "none",
      customRecurrence: "FREQ=WEEKLY;BYDAY=MO",
      recurrenceEnd: "",
    });
  }, [open, selectedDate, eventToEdit, userTimezone]);

  function buildRRule(): string | null {
    if (formData.recurrence === "none") return null;

    if (formData.recurrence === "custom") {
      return formData.customRecurrence || null;
    }

    const [y, m, d] = formData.dateTime.slice(0, 10).split("-").map(Number);
    const startDate = new Date(y, (m || 1) - 1, d || 1);
    const byDay = DAYS_OF_WEEK[startDate.getDay()];

    switch (formData.recurrence) {
      case "weekly":
        return `FREQ=WEEKLY;BYDAY=${byDay}`;
      case "biweekly":
        return `FREQ=WEEKLY;INTERVAL=2;BYDAY=${byDay}`;
      case "monthly":
        return `FREQ=MONTHLY;BYMONTHDAY=${startDate.getDate()}`;
      default:
        return null;
    }
  }

  function handleStartChange(nextStart: string) {
    setEndTimeError(null);
    setFormData((prev) => {
      const nextEnd = recomputeWallEndForStartChange(
        prev.dateTime,
        prev.endTime,
        nextStart,
        selectedDuration
      );
      const nextStartDate = nextStart.slice(0, 10);
      const nextRecurrenceEnd =
        prev.recurrenceEnd && nextStartDate && prev.recurrenceEnd < nextStartDate
          ? nextStartDate
          : prev.recurrenceEnd;
      return {
        ...prev,
        dateTime: nextStart,
        endTime: nextEnd,
        recurrenceEnd: nextRecurrenceEnd,
      };
    });
  }

  function handleEndChange(nextEnd: string) {
    setFormData((prev) => ({ ...prev, endTime: nextEnd }));
    if (!nextEnd) {
      setSelectedDuration(null);
      setEndTimeError(null);
      return;
    }
    const diff = diffWallTimeMinutes(formData.dateTime, nextEnd);
    if (diff === null) {
      setEndTimeError(null);
      return;
    }
    if (diff < 0) {
      setSelectedDuration(null);
      setEndTimeError("End date & time cannot be before start.");
      return;
    }
    setEndTimeError(null);
    const matched = matchDurationPreset(diff);
    setSelectedDuration(matched === "custom" ? null : matched);
  }

  function handleEndBlur() {
    if (!formData.dateTime || !formData.endTime) return;
    if (!isValidWallTime(formData.dateTime) || !isValidWallTime(formData.endTime)) {
      return;
    }
    const clampedEnd = ensureWallEndNotBeforeStart(formData.dateTime, formData.endTime);
    if (clampedEnd !== formData.endTime) {
      setFormData((prev) => ({ ...prev, endTime: clampedEnd }));
      setSelectedDuration(null);
      setEndTimeError(null);
    }
  }

  function handleDurationPreset(minutes: number) {
    setSelectedDuration(minutes);
    setEndTimeError(null);
    setFormData((prev) => ({
      ...prev,
      endTime: isValidWallTime(prev.dateTime)
        ? addMinutesToWallTime(prev.dateTime, minutes)
        : prev.endTime,
    }));
  }

  function handleCustomDuration() {
    setSelectedDuration(null);
    setEndTimeError(null);
    endInputRef.current?.focus();
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!formData.title.trim() || !formData.dateTime) return;

    const endDiff = formData.endTime
      ? diffWallTimeMinutes(formData.dateTime, formData.endTime)
      : null;
    if (endDiff !== null && endDiff < 0) {
      setFormData((prev) => ({ ...prev, endTime: prev.dateTime }));
      setEndTimeError("End was adjusted to match start time. Review and save.");
      endInputRef.current?.focus();
      return;
    }

    setLoading(true);
    try {
      const recurrenceRule = buildRRule();
      const recurrenceEnd =
        formData.recurrence !== "none" && formData.recurrenceEnd
          ? wallTimeToIso(`${formData.recurrenceEnd}T23:59`, userTimezone)
          : null;

      const isoDateTime = wallTimeToIso(formData.dateTime, userTimezone);
      const safeEndWall = formData.endTime
        ? ensureWallEndNotBeforeStart(formData.dateTime, formData.endTime)
        : "";
      const isoEndTime = safeEndWall
        ? wallTimeToIso(safeEndWall, userTimezone)
        : undefined;

      if (eventToEdit) {
        await updateEvent(eventToEdit.id, {
          title: formData.title.trim(),
          dateTime: isoDateTime,
          endTime: isoEndTime ?? null,
          location: formData.location.trim() || null,
          notes: formData.notes.trim() || null,
          recurrenceRule: recurrenceRule || null,
          recurrenceEnd,
        });

        if (travelLoaded) {
          await updateEventTravelMetadataAction({
            eventId: eventToEdit.id,
            isTravel,
            noteIds: selectedNoteIds,
          }).catch(() => {});
        }
      } else {
        const createdId = await createEvent({
          title: formData.title.trim(),
          dateTime: isoDateTime,
          endTime: isoEndTime,
          location: formData.location.trim() || undefined,
          notes: formData.notes.trim() || undefined,
          recurrenceRule: recurrenceRule || undefined,
          recurrenceEnd: recurrenceEnd || undefined,
        });

        if (isTravel || selectedNoteIds.length > 0) {
          await attachTravelMetadataToEventAction({
            eventId: createdId,
            title: formData.title.trim(),
            dateTime: isoDateTime,
            isTravel,
            noteIds: selectedNoteIds,
          }).catch(() => {});
        }
      }

      onOpenChange(false);
      setIsTravel(false);
      setSelectedNoteIds([]);
      setFormData({
        title: "",
        dateTime: "",
        endTime: "",
        location: "",
        notes: "",
        recurrence: "none",
        customRecurrence: "FREQ=WEEKLY;BYDAY=MO",
        recurrenceEnd: "",
      });
    } catch (error) {
      console.error(
        eventToEdit ? "Failed to update event:" : "Failed to create event:",
        error
      );
    } finally {
      setLoading(false);
    }
  }

  if (!open) return null;

  const currentDiffMinutes =
    formData.dateTime && formData.endTime
      ? diffWallTimeMinutes(formData.dateTime, formData.endTime)
      : null;
  const isCustomDuration =
    selectedDuration === null &&
    currentDiffMinutes !== null &&
    currentDiffMinutes >= 0;
  const durationSummary =
    currentDiffMinutes !== null && currentDiffMinutes >= 0
      ? currentDiffMinutes === 0
        ? "0 min (Custom)"
        : selectedDuration !== null
          ? formatDurationLabel(selectedDuration)
          : `${formatDurationLabel(currentDiffMinutes)} · Custom`
      : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/40 backdrop-blur-sm"
      onClick={() => onOpenChange(false)}
    >
      <div
        className={cn(
          "w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-2xl border bg-card shadow-2xl",
          "animate-in slide-in-from-bottom-4 sm:zoom-in-95 duration-200"
        )}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between p-4 border-b border-border">
          <div className="flex items-center gap-2">
            <CalendarDays className="h-5 w-5 text-primary" />
            <h2 className="font-serif text-lg font-bold">
              {isEditMode ? "Edit Event" : "New Event"}
            </h2>
          </div>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            aria-label="Close event dialog"
            className="p-1.5 rounded-md hover:bg-accent transition-colors"
          >
            <X className="h-4 w-4 text-muted-foreground" />
          </button>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="p-4 space-y-4">
          {/* Title */}
          <div>
            <label className="text-xs font-medium text-muted-foreground mb-1 block">
              Event Title
            </label>
            <input
              type="text"
              value={formData.title}
              onChange={(e) => setFormData(prev => ({ ...prev, title: e.target.value }))}
              placeholder="e.g., Team meeting"
              className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
              autoFocus
            />
          </div>

          {/* Date & Time */}
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="event-start-input"
                  className="text-xs font-medium text-muted-foreground mb-1 block"
                >
                  <Calendar className="h-3 w-3 inline mr-1" />
                  Start
                </label>
                <input
                  id="event-start-input"
                  type="datetime-local"
                  value={formData.dateTime}
                  onChange={(e) => handleStartChange(e.target.value)}
                  className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
                />
              </div>
              <div>
                <label
                  htmlFor="event-end-input"
                  className="text-xs font-medium text-muted-foreground mb-1 block"
                >
                  <Clock className="h-3 w-3 inline mr-1" />
                  End
                </label>
                <input
                  id="event-end-input"
                  ref={endInputRef}
                  type="datetime-local"
                  min={formData.dateTime || undefined}
                  value={formData.endTime}
                  onChange={(e) => handleEndChange(e.target.value)}
                  onBlur={handleEndBlur}
                  aria-invalid={endTimeError ? true : undefined}
                  className={cn(
                    "w-full h-10 rounded-lg border bg-background px-3 text-sm",
                    endTimeError ? "border-destructive" : "border-input"
                  )}
                />
              </div>
            </div>

            {endTimeError && (
              <p className="text-xs text-destructive" role="alert">
                {endTimeError}
              </p>
            )}

            <DurationPresetPicker
              label="Duration"
              selectedMinutes={selectedDuration}
              isCustomActive={isCustomDuration}
              summaryText={durationSummary}
              onSelectPreset={handleDurationPreset}
              onSelectCustom={handleCustomDuration}
              disabled={!formData.dateTime}
            />
          </div>

          {/* Location */}
          <div>
            <label className="text-xs font-medium text-muted-foreground mb-1 block">
              <MapPin className="h-3 w-3 inline mr-1" />
              Location (optional)
            </label>
            <input
              type="text"
              value={formData.location}
              onChange={(e) => setFormData(prev => ({ ...prev, location: e.target.value }))}
              placeholder="e.g., Room 101"
              className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
            />
          </div>

          {/* Notes */}
          <div>
            <label className="text-xs font-medium text-muted-foreground mb-1 block">
              Notes (optional)
            </label>
            <textarea
              value={formData.notes}
              onChange={(e) => setFormData(prev => ({ ...prev, notes: e.target.value }))}
              placeholder="Add any additional details..."
              rows={2}
              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm resize-none"
            />
          </div>

          {/* Recurrence */}
          <div>
            <label className="text-xs font-medium text-muted-foreground mb-1 block">
              <Repeat className="h-3 w-3 inline mr-1" />
              Repeat
            </label>
            <select
              value={formData.recurrence}
              onChange={(e) => setFormData(prev => ({ ...prev, recurrence: e.target.value as EventFormData["recurrence"] }))}
              className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
            >
              {RECURRENCE_OPTIONS.map(opt => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>

            {/* Custom recurrence input */}
            {formData.recurrence === "custom" && (
              <input
                type="text"
                value={formData.customRecurrence}
                onChange={(e) => setFormData(prev => ({ ...prev, customRecurrence: e.target.value }))}
                placeholder="e.g., FREQ=WEEKLY;BYDAY=MO,WE,FR"
                className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm mt-2"
              />
            )}

            {/* Recurrence end date */}
            {formData.recurrence !== "none" && (
              <div className="mt-2">
                <label className="text-xs text-muted-foreground mb-1 block">
                  Repeat until (optional)
                </label>
                <input
                  type="date"
                  min={formData.dateTime ? formData.dateTime.slice(0, 10) : undefined}
                  value={formData.recurrenceEnd}
                  onChange={(e) => setFormData(prev => ({ ...prev, recurrenceEnd: e.target.value }))}
                  className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
                />
              </div>
            )}
          </div>

          {/* Travel & Tickets */}
          <div className="space-y-2 border-t border-border pt-3">
            <label className="flex items-center justify-between text-xs font-medium text-foreground min-h-[44px]">
              <span>Travel</span>
              <input
                type="checkbox"
                checked={isTravel}
                onChange={(e) => {
                  const next = e.target.checked;
                  setIsTravel(next);
                  if (next && docChoices.length === 0) {
                    void getDocumentLibraryChoicesAction().then(setDocChoices);
                  }
                }}
                className="h-4 w-4"
              />
            </label>

            {isTravel && docChoices.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-xs text-muted-foreground">
                  Attach tickets/documents from Document Library:
                </p>
                <div className="max-h-32 overflow-y-auto divide-y divide-border rounded-lg border border-border">
                  {docChoices.map((doc) => {
                    const checked = selectedNoteIds.includes(doc.id);
                    return (
                      <label
                        key={doc.id}
                        className="flex items-center gap-2 px-3 py-2 text-xs text-foreground cursor-pointer hover:bg-muted/50"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            setSelectedNoteIds((prev) =>
                              e.target.checked
                                ? [...prev, doc.id]
                                : prev.filter((id) => id !== doc.id)
                            )
                          }
                          className="h-4 w-4"
                        />
                        <span className="truncate">{doc.title}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Actions */}
          <div className="flex gap-2 pt-2">
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className="flex-1 h-10 rounded-lg border border-input text-sm font-medium hover:bg-accent transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading || !formData.title.trim() || !formData.dateTime}
              className="flex-1 h-10 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 transition-colors disabled:opacity-50"
            >
              {loading
                ? isEditMode
                  ? "Saving..."
                  : "Creating..."
                : isEditMode
                  ? "Save Changes"
                  : "Create Event"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
