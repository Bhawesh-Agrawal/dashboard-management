const ROUTINE_MARKER_REGEX = /\[\[routine:([a-zA-Z0-9-]+)\]\]\s*/;

export function extractRoutineIdFromNotes(notes: string | null | undefined): string | null {
  if (!notes) return null;
  const match = notes.match(ROUTINE_MARKER_REGEX);
  return match?.[1] ?? null;
}

export function stripRoutineMarkerFromNotes(notes: string | null | undefined): string | null {
  if (!notes) return null;
  const cleaned = notes.replace(ROUTINE_MARKER_REGEX, "").trim();
  return cleaned.length > 0 ? cleaned : null;
}

export function embedRoutineIdInNotes(
  notes: string | null | undefined,
  routineId: string | null | undefined
): string | null {
  const clean = stripRoutineMarkerFromNotes(notes);
  if (!routineId) return clean;
  const marker = `[[routine:${routineId}]]`;
  return clean ? `${marker} ${clean}` : marker;
}
