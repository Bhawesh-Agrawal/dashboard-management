import crypto from "node:crypto";
import type { TripKind } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { DEFAULT_TIMEZONE } from "@/lib/timezone";
import type { FetchedGoogleEvent } from "@/features/calendar/lib/google-calendar";
import { lookupAirport } from "./airports";

export interface DetectedGoogleTravel {
  clientRequestId: string;
  kind: "flight" | "train" | "bus";
  title: string;
  carrier: string;
  number: string;
  originCode: string;
  originName: string;
  originCity: string;
  destCode: string;
  destName: string;
  destCity: string;
  departAt: Date;
  arriveAt: Date;
  departTz: string;
  arriveTz: string;
  bookingRef: string | null;
  seat: string | null;
  terminalDep: string | null;
  notes: string;
}

const FALSE_POSITIVE_REGEX =
  /\b(?:flight\s+simulator|test\s+flight|train(?:ing)?\s+(?:session|model|dataset|ml|ai|workshop|camp|program)|brain\s+train|power\s+train|data\s+bus|usb\s+bus|can\s+bus)\b/i;

const EXPLICIT_TICKET_MARKER_REGEX =
  /\b(?:pnr\s*[:#-]?\s*[a-z0-9]{5,10}|booking\s*(?:ref(?:erence)?|id)\s*[:#-]?|confirmation\s*(?:code|number)\s*[:#-]?|irctc|boarding\s+pass)\b/i;

const TRAIN_PATTERNS = [
  /^train\s+(?:to|from)\s+/i,
  /\btrain\s+(?:no\.?|#|number)?\s*\d{4,5}\b/i,
  /\b(?:irctc|rajdhani|shatabdi|vande\s*bharat|duronto|garib\s*rath|tejas\s*express|jan\s*shatabdi)\b/i,
  /\btrain\s+(?:ticket|booking|reservation|journey)\b/i,
];

const FLIGHT_PATTERNS = [
  /^flight\s+(?:to|from)\s+/i,
  /\bflight\s+(?:no\.?|#|number)?\s*[A-Z0-9]{2}\s*-?\s*\d{2,4}\b/i,
  /\bflight\s+(?:ticket|booking|reservation|departure)\b/i,
  /\b(?:boarding\s+pass|air\s*india|indigo|vistara|spicejet|akasa|emirates|lufthansa|qatar\s+airways|british\s+airways)\b/i,
];

const BUS_PATTERNS = [
  /^bus\s+(?:to|from)\s+/i,
  /\b(?:redbus|abhibus|flixbus|greyhound|volvo\s+bus|sleeper\s+bus)\b/i,
  /\bbus\s+(?:ticket|booking|reservation|journey)\b/i,
];

function cleanPlace(raw: string | null | undefined): string {
  if (!raw) return "";
  return raw
    .replace(/\([^)]*\)/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[,.\-:\s]+|[,.\-:\s]+$/g, "")
    .trim()
    .slice(0, 80);
}

function extractRouteFromText(
  title: string,
  location: string | null
): { origin: string; dest: string } {
  const cleanedTitle = title
    .replace(/^(?:train|flight|bus)\s*/i, "")
    .replace(/\([^)]*\)/g, " ")
    .trim();

  // "from <origin> to <dest>"
  const fromToMatch = /\bfrom\s+(.+?)\s+to\s+(.+)$/i.exec(cleanedTitle);
  if (fromToMatch) {
    return {
      origin: cleanPlace(fromToMatch[1]),
      dest: cleanPlace(fromToMatch[2]),
    };
  }

  // "<origin> -> <dest>" or "<origin> → <dest>"
  const arrowMatch = /^(.+?)\s*(?:→|->)\s*(.+)$/.exec(cleanedTitle);
  if (arrowMatch) {
    return {
      origin: cleanPlace(arrowMatch[1]),
      dest: cleanPlace(arrowMatch[2]),
    };
  }

  // "to <dest>"
  const toMatch = /\bto\s+(.+)$/i.exec(cleanedTitle);
  if (toMatch) {
    return {
      origin: cleanPlace(location),
      dest: cleanPlace(toMatch[1]),
    };
  }

  return {
    origin: cleanPlace(location),
    dest: "",
  };
}

function extractBookingRef(text: string): string | null {
  const m =
    /\b(?:pnr|booking\s*(?:ref(?:erence)?|id)|confirmation(?:\s*(?:code|number))?)\s*[:#-]?\s*([A-Z0-9]{5,12})\b/i.exec(
      text
    );
  return m?.[1] ? m[1].toUpperCase() : null;
}

function extractSeat(text: string): string | null {
  const coachBerth =
    /\b(?:coach|bogie)\s*[:#-]?\s*([A-Z0-9]{1,4})[,\s/-]+(?:seat|berth)\s*[:#-]?\s*(\d{1,3}[A-Z]?)\b/i.exec(
      text
    );
  if (coachBerth) {
    return `${coachBerth[1].toUpperCase()}-${coachBerth[2].toUpperCase()}`.slice(0, 24);
  }
  const seat = /\b(?:seat|berth)\s*[:#-]?\s*(\d{1,3}[A-F]?|[A-Z]\d{1,2})\b/i.exec(text);
  return seat?.[1] ? seat[1].toUpperCase().slice(0, 24) : null;
}

function extractTerminal(text: string): string | null {
  const m = /\b(?:terminal|platform)\s*[:#-]?\s*([A-Z0-9]{1,8})\b/i.exec(text);
  return m?.[1] ? m[1].toUpperCase().slice(0, 30) : null;
}

function extractTransportNumber(
  mode: "flight" | "train" | "bus",
  text: string
): { carrier: string; number: string } {
  if (mode === "train") {
    const trainNum = /\b(?:train\s*(?:no\.?|#|number)?\s*)?(\d{4,5})\b/i.exec(text);
    return {
      carrier: /\birctc\b/i.test(text) ? "IRCTC" : "",
      number: trainNum?.[1] ?? "",
    };
  }
  if (mode === "flight") {
    const flightNum = /\b([A-Z]{2}|\d[A-Z]|[A-Z]\d)\s*-?\s*(\d{2,4})\b/.exec(text);
    if (flightNum && !/^(AM|PM|TO|AT|IN|ON|BY|NO)$/i.test(flightNum[1])) {
      return {
        carrier: flightNum[1].toUpperCase(),
        number: `${flightNum[1].toUpperCase()} ${flightNum[2]}`,
      };
    }
  }
  return { carrier: "", number: "" };
}

function extractAirportCode(value: string): string {
  const m = /\b([A-Z]{3})\b/.exec(value.trim());
  if (m && lookupAirport(m[1])) return m[1];
  return "";
}

export function buildGcalClientRequestId(googleEventId: string): string {
  const hash = crypto
    .createHash("sha256")
    .update(googleEventId)
    .digest("hex")
    .slice(0, 48);
  return `gcal:${hash}`;
}

export function detectTravelFromGoogleEvent(
  event: FetchedGoogleEvent,
  userTimezone = DEFAULT_TIMEZONE
): DetectedGoogleTravel | null {
  if (event.isBirthday) return null;
  if (!(event.start instanceof Date) || Number.isNaN(event.start.getTime())) {
    return null;
  }

  const title = (event.title || "").trim();
  const description = (event.description || "").trim();
  const combined = `${title}\n${description}`;

  if (!title || FALSE_POSITIVE_REGEX.test(combined)) {
    return null;
  }

  if (event.isAllDay && !EXPLICIT_TICKET_MARKER_REGEX.test(combined)) {
    return null;
  }

  let kind: "flight" | "train" | "bus" | null = null;
  if (TRAIN_PATTERNS.some((re) => re.test(title) || re.test(description))) {
    kind = "train";
  } else if (FLIGHT_PATTERNS.some((re) => re.test(title) || re.test(description))) {
    kind = "flight";
  } else if (BUS_PATTERNS.some((re) => re.test(title) || re.test(description))) {
    kind = "bus";
  }

  if (!kind) return null;

  const { origin, dest } = extractRouteFromText(title, event.location);
  const originCode = kind === "flight" ? extractAirportCode(origin) : "";
  const destCode = kind === "flight" ? extractAirportCode(dest) : "";
  const originAp = originCode ? lookupAirport(originCode) : null;
  const destAp = destCode ? lookupAirport(destCode) : null;

  const departTz = originAp?.tz || userTimezone || DEFAULT_TIMEZONE;
  const arriveTz = destAp?.tz || departTz;

  const departAt = event.start;
  const arriveAt =
    event.end && event.end.getTime() > departAt.getTime()
      ? event.end
      : new Date(departAt.getTime() + 2 * 60 * 60_000);

  const { carrier, number } = extractTransportNumber(kind, combined);
  const bookingRef = extractBookingRef(combined);
  const seat = extractSeat(combined);
  const terminalDep = extractTerminal(combined);

  const modeLabel =
    kind === "train" ? "Train" : kind === "flight" ? "Flight" : "Bus";
  const resolvedOrigin = originAp?.city || origin || "Origin";
  const resolvedDest = destAp?.city || dest || "";
  const cleanTitle =
    resolvedDest && resolvedOrigin !== "Origin"
      ? `${modeLabel}: ${resolvedOrigin} → ${resolvedDest}`
      : title.slice(0, 120);

  return {
    clientRequestId: buildGcalClientRequestId(event.id),
    kind,
    title: cleanTitle,
    carrier,
    number,
    originCode,
    originName: originAp?.name || origin || "",
    originCity: originAp?.city || origin || "",
    destCode,
    destName: destAp?.name || dest || "",
    destCity: destAp?.city || dest || "",
    departAt,
    arriveAt,
    departTz,
    arriveTz,
    bookingRef,
    seat,
    terminalDep,
    notes: `Auto-added from Google Calendar (${event.calendarName})`,
  };
}

/**
 * Idempotently persist travel bookings (train/flight/bus) detected in Google Calendar
 * into Trips & Tickets (Trip + TripSegment). Never creates duplicate Trips for the same
 * Google Calendar event or overlapping manually added trip segments.
 */
export async function syncDetectedTravelFromGoogleEvents(
  userId: string,
  googleEvents: FetchedGoogleEvent[],
  userTimezone = DEFAULT_TIMEZONE
): Promise<Array<{ tripId: string; title: string; kind: TripKind }>> {
  if (!googleEvents.length) return [];
  if (
    typeof prisma.trip?.findMany !== "function" ||
    typeof prisma.trip?.create !== "function"
  ) {
    return [];
  }

  const detected: DetectedGoogleTravel[] = [];
  const seenReqIds = new Set<string>();
  for (const ev of googleEvents) {
    const item = detectTravelFromGoogleEvent(ev, userTimezone);
    if (!item || seenReqIds.has(item.clientRequestId)) continue;
    seenReqIds.add(item.clientRequestId);
    detected.push(item);
  }

  if (detected.length === 0) return [];

  const candidateIds = detected.map((d) => d.clientRequestId);
  const minDepartMs = Math.min(...detected.map((d) => d.departAt.getTime()));
  const maxDepartMs = Math.max(...detected.map((d) => d.departAt.getTime()));
  const windowBufferMs = 90 * 60_000;

  const [existingTrips, nearbySegments] = await Promise.all([
    prisma.trip.findMany({
      where: {
        userId,
        clientRequestId: { in: candidateIds },
      },
      select: { clientRequestId: true },
    }),
    typeof prisma.tripSegment?.findMany === "function"
      ? prisma.tripSegment.findMany({
          where: {
            userId,
            trip: { status: "active" },
            departAt: {
              gte: new Date(minDepartMs - windowBufferMs),
              lte: new Date(maxDepartMs + windowBufferMs),
            },
          },
          select: {
            departAt: true,
            trip: { select: { kind: true } },
          },
        })
      : Promise.resolve([]),
  ]);

  const existingReqIdSet = new Set(
    existingTrips
      .map((t) => t.clientRequestId)
      .filter((id): id is string => Boolean(id))
  );

  const created: Array<{ tripId: string; title: string; kind: TripKind }> = [];

  for (const item of detected) {
    if (existingReqIdSet.has(item.clientRequestId)) continue;

    const hasNearbySameKind = nearbySegments.some(
      (seg) =>
        seg.trip.kind === item.kind &&
        Math.abs(seg.departAt.getTime() - item.departAt.getTime()) <= windowBufferMs
    );
    if (hasNearbySameKind) continue;

    try {
      const trip = await prisma.$transaction(async (tx) => {
        const createdTrip = await tx.trip.create({
          data: {
            userId,
            kind: item.kind,
            title: item.title,
            bookingRef: item.bookingRef,
            passengers: [],
            notes: item.notes,
            status: "active",
            clientRequestId: item.clientRequestId,
          },
        });

        await tx.tripSegment.create({
          data: {
            tripId: createdTrip.id,
            userId,
            order: 0,
            carrier: item.carrier,
            number: item.number,
            originCode: item.originCode,
            originName: item.originName,
            originCity: item.originCity,
            destCode: item.destCode,
            destName: item.destName,
            destCity: item.destCity,
            departAt: item.departAt,
            arriveAt: item.arriveAt,
            departTz: item.departTz,
            arriveTz: item.arriveTz,
            terminalDep: item.terminalDep,
            seat: item.seat,
            calendarEventId: null,
          },
        });

        return createdTrip;
      });

      created.push({ tripId: trip.id, title: trip.title, kind: trip.kind });
      existingReqIdSet.add(item.clientRequestId);
    } catch (err) {
      // Ignore P2002 race condition if another concurrent request created it first
      if (
        err &&
        typeof err === "object" &&
        "code" in err &&
        (err as { code?: unknown }).code === "P2002"
      ) {
        continue;
      }
      console.error("[GCalTravelSync] Failed to save detected trip:", err);
    }
  }

  return created;
}
