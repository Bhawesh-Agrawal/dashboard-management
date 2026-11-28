function getTzParts(date: Date, timeZone: string) {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
  const parts = fmt.formatToParts(date);
  const get = (type: string) => {
    const val = parts.find((p) => p.type === type)?.value ?? "0";
    return Number(val);
  };
  const hour = get("hour") === 24 ? 0 : get("hour");
  return {
    year: get("year"),
    month: get("month"),
    day: get("day"),
    hour,
    minute: get("minute"),
    second: get("second"),
  };
}

/**
 * Convert a local wall-clock timestamp ("YYYY-MM-DDTHH:mm") in `timeZone`
 * to a UTC Date instant, handling half-hour/45-minute offsets and DST transitions.
 */
export function localWallTimeToInstant(localIso: string, timeZone: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(localIso.trim());
  if (!match) {
    throw new Error(`Invalid local wall time: ${localIso}`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);

  const targetUtcMs = Date.UTC(year, month - 1, day, hour, minute, 0);

  // Two-pass fixed-point iteration resolves DST transitions cleanly
  let guessMs = targetUtcMs;
  for (let i = 0; i < 3; i++) {
    const p = getTzParts(new Date(guessMs), timeZone);
    const actualAsUtcMs = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, 0);
    const diffMs = targetUtcMs - actualAsUtcMs;
    if (diffMs === 0) break;
    guessMs += diffMs;
  }

  return new Date(guessMs);
}

export function instantToLocalWallTime(date: Date, timeZone: string): string {
  const p = getTzParts(date, timeZone);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}`;
}

export function formatLocalDateTime(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone,
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}
