"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUserId } from "@/lib/auth";
import { localWallTimeToInstant } from "./tz";
import { lookupAirport } from "./airports";
import type { SaveTripPayload } from "@/features/tickets/components/trip-review-client";

const SegmentInputSchema = z.object({
  mode: z.enum(["flight", "train", "bus"]),
  carrier: z.string().max(80).default(""),
  flightOrTrainNumber: z.string().max(40).default(""),
  originCode: z.string().max(10).default(""),
  originCity: z.string().max(80).default(""),
  originTerminal: z.string().max(30).default(""),
  originTimezone: z.string().max(64).default("UTC"),
  destinationCode: z.string().max(10).default(""),
  destinationCity: z.string().max(80).default(""),
  destinationTerminal: z.string().max(30).default(""),
  destinationTimezone: z.string().max(64).default("UTC"),
  departDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  departTime: z.string().regex(/^\d{2}:\d{2}$/),
  arriveDate: z.string().optional().default(""),
  arriveTime: z.string().optional().default(""),
  seat: z.string().max(24).default(""),
  cabinOrClass: z.string().max(40).default(""),
});

const SaveTripSchema = z.object({
  clientRequestId: z.string().min(1).max(120),
  fileId: z.string().nullable(),
  kind: z.enum(["flight", "train", "bus", "mixed"]),
  title: z.string().min(1).max(120),
  bookingRef: z.string().max(30).default(""),
  passengerNames: z.array(z.string().max(80)).max(12).default([]),
  checkinReminder: z.boolean().default(true),
  leaveReminder: z.boolean().default(true),
  segments: z.array(SegmentInputSchema).min(1).max(12),
});

function buildEventTitle(seg: z.infer<typeof SegmentInputSchema>): string {
  const modeLabel =
    seg.mode === "flight" ? "Flight" : seg.mode === "train" ? "Train" : "Bus";
  const numPart = seg.flightOrTrainNumber.trim() ? ` ${seg.flightOrTrainNumber.trim()}` : "";
  const from = seg.originCode.trim() || seg.originCity.trim() || "Origin";
  const to = seg.destinationCode.trim() || seg.destinationCity.trim() || "Destination";
  // Never include bookingRef in calendar Event title
  return `${modeLabel}${numPart}: ${from} → ${to}`;
}

export async function saveTripAction(rawPayload: SaveTripPayload): Promise<{
  tripId: string;
  reminders: Array<{ legIndex: number; checkinAt: string | null; leaveAt: string | null }>;
}> {
  const userId = await getCurrentUserId();
  const payload = SaveTripSchema.parse(rawPayload);

  const existing = await prisma.trip.findUnique({
    where: {
      userId_clientRequestId: {
        userId,
        clientRequestId: payload.clientRequestId,
      },
    },
    select: { id: true },
  });

  if (existing) {
    return { tripId: existing.id, reminders: [] };
  }

  const pref = await prisma.userDashboardPreference.findUnique({
    where: { userId },
    select: {
      airportBufferMinutes: true,
      travelToAirportMinutes: true,
      checkinReminderHours: true,
    },
  });

  const checkinHours = pref?.checkinReminderHours ?? 24;
  const airportBufferMin = pref?.airportBufferMinutes ?? 120;
  const travelToAirportMin = pref?.travelToAirportMinutes ?? 45;

  const computedReminders: Array<{
    legIndex: number;
    checkinAt: string | null;
    leaveAt: string | null;
  }> = [];

  const tripKind = payload.kind === "mixed" ? "other" : payload.kind;

  const trip = await prisma.$transaction(async (tx) => {
    const createdTrip = await tx.trip.create({
      data: {
        userId,
        kind: tripKind,
        title: payload.title.trim(),
        bookingRef: payload.bookingRef.trim() || null,
        passengers: payload.passengerNames,
        status: "active",
        clientRequestId: payload.clientRequestId,
      },
    });

    const preparedSegments = payload.segments.map((seg, i) => {
      const originCode = seg.originCode.trim().toUpperCase();
      const destCode = seg.destinationCode.trim().toUpperCase();
      const originAp = originCode ? lookupAirport(originCode) : null;
      const destAp = destCode ? lookupAirport(destCode) : null;

      const departTz = originAp?.tz || seg.originTimezone || "UTC";
      const arriveTz = destAp?.tz || seg.destinationTimezone || departTz;

      const departAt = localWallTimeToInstant(
        `${seg.departDate}T${seg.departTime}`,
        departTz
      );

      let arriveAt: Date;
      if (seg.arriveDate && seg.arriveTime) {
        arriveAt = localWallTimeToInstant(
          `${seg.arriveDate}T${seg.arriveTime}`,
          arriveTz
        );
        if (arriveAt.getTime() <= departAt.getTime()) {
          arriveAt = new Date(departAt.getTime() + 2 * 60 * 60_000);
        }
      } else {
        arriveAt = new Date(departAt.getTime() + 2 * 60 * 60_000);
      }

      const bufferMin =
        seg.mode === "flight"
          ? airportBufferMin + travelToAirportMin
          : 45 + Math.min(travelToAirportMin, 30);

      computedReminders.push({
        legIndex: i,
        checkinAt: payload.checkinReminder
          ? new Date(departAt.getTime() - checkinHours * 3_600_000).toISOString()
          : null,
        leaveAt: payload.leaveReminder
          ? new Date(departAt.getTime() - bufferMin * 60_000).toISOString()
          : null,
      });

      return {
        seg,
        order: i,
        originCode,
        destCode,
        originAp,
        destAp,
        departAt,
        arriveAt,
        departTz,
        arriveTz,
      };
    });

    const createdEvents = await tx.event.createManyAndReturn({
      data: preparedSegments.map((item) => ({
        userId,
        title: buildEventTitle(item.seg),
        dateTime: item.departAt,
        endTime: item.arriveAt,
        location:
          item.originAp?.name || item.seg.originCity.trim() || item.originCode || null,
        notes: item.seg.originTerminal.trim()
          ? `Terminal ${item.seg.originTerminal.trim()}`
          : null,
        eventType: "general",
        isTravel: true,
      })),
      select: { id: true },
    });

    await tx.tripSegment.createMany({
      data: preparedSegments.map((item, idx) => ({
        tripId: createdTrip.id,
        userId,
        order: item.order,
        carrier: item.seg.carrier.trim(),
        number: item.seg.flightOrTrainNumber.trim(),
        originCode: item.originCode,
        originName: item.originAp?.name || item.seg.originCity.trim() || item.originCode,
        originCity: item.seg.originCity.trim() || item.originAp?.city || item.originCode,
        destCode: item.destCode,
        destName: item.destAp?.name || item.seg.destinationCity.trim() || item.destCode,
        destCity: item.seg.destinationCity.trim() || item.destAp?.city || item.destCode,
        departAt: item.departAt,
        arriveAt: item.arriveAt,
        departTz: item.departTz,
        arriveTz: item.arriveTz,
        terminalDep: item.seg.originTerminal.trim() || null,
        terminalArr: item.seg.destinationTerminal.trim() || null,
        seat: item.seg.seat.trim() || null,
        cabin: item.seg.cabinOrClass.trim() || null,
        calendarEventId: createdEvents[idx]?.id ?? null,
      })),
    });

    if (payload.fileId) {
      await tx.tripFile.updateMany({
        where: { id: payload.fileId, userId },
        data: { tripId: createdTrip.id, status: "attached" },
      });
    }

    return createdTrip;
  });

  revalidatePath("/trips");
  revalidatePath("/today");
  revalidatePath("/calendar");
  revalidatePath("/brief");

  return { tripId: trip.id, reminders: computedReminders };
}

export async function updateTripAction(
  tripId: string,
  patch: {
    title?: string;
    bookingRef?: string | null;
    notes?: string | null;
    segmentUpdates?: Array<{
      id: string;
      seat?: string | null;
      gateDep?: string | null;
      terminalDep?: string | null;
    }>;
  }
) {
  const userId = await getCurrentUserId();
  const existing = await prisma.trip.findFirst({
    where: { id: tripId, userId },
    select: { id: true },
  });
  if (!existing) throw new Error("Trip not found");

  await prisma.$transaction(async (tx) => {
    await tx.trip.update({
      where: { id: tripId },
      data: {
        ...(patch.title !== undefined ? { title: patch.title.trim() } : {}),
        ...(patch.bookingRef !== undefined
          ? { bookingRef: patch.bookingRef?.trim() || null }
          : {}),
        ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
      },
    });

    if (patch.segmentUpdates && patch.segmentUpdates.length > 0) {
      await Promise.all(
        patch.segmentUpdates.map((seg) =>
          tx.tripSegment.updateMany({
            where: { id: seg.id, tripId, userId },
            data: {
              ...(seg.seat !== undefined ? { seat: seg.seat?.trim() || null } : {}),
              ...(seg.gateDep !== undefined
                ? { gateDep: seg.gateDep?.trim() || null }
                : {}),
              ...(seg.terminalDep !== undefined
                ? { terminalDep: seg.terminalDep?.trim() || null }
                : {}),
            },
          })
        )
      );
    }
  });

  revalidatePath("/trips");
  revalidatePath(`/trips/${tripId}`);
  revalidatePath("/today");
}

export async function cancelTripAction(tripId: string) {
  const userId = await getCurrentUserId();
  const trip = await prisma.trip.findFirst({
    where: { id: tripId, userId },
    include: { segments: { select: { calendarEventId: true } } },
  });
  if (!trip) throw new Error("Trip not found");

  const eventIds = trip.segments
    .map((s) => s.calendarEventId)
    .filter((id): id is string => Boolean(id));

  await prisma.$transaction(async (tx) => {
    await tx.trip.update({
      where: { id: tripId },
      data: { status: "cancelled" },
    });
    if (eventIds.length > 0) {
      await tx.event.deleteMany({
        where: { id: { in: eventIds }, userId },
      });
    }
  });

  revalidatePath("/trips");
  revalidatePath(`/trips/${tripId}`);
  revalidatePath("/today");
  revalidatePath("/calendar");
  revalidatePath("/brief");
}

export async function deleteTripAction(tripId: string) {
  const userId = await getCurrentUserId();
  const trip = await prisma.trip.findFirst({
    where: { id: tripId, userId },
    include: { segments: { select: { calendarEventId: true } } },
  });
  if (!trip) throw new Error("Trip not found");

  const eventIds = trip.segments
    .map((s) => s.calendarEventId)
    .filter((id): id is string => Boolean(id));

  await prisma.$transaction(async (tx) => {
    if (eventIds.length > 0) {
      await tx.event.deleteMany({
        where: { id: { in: eventIds }, userId },
      });
    }
    await tx.trip.delete({
      where: { id: tripId },
    });
  });

  revalidatePath("/trips");
  revalidatePath("/today");
  revalidatePath("/calendar");
  revalidatePath("/brief");
}

export async function getTripByCalendarEventIdAction(
  eventId: string
): Promise<{ tripId: string; title: string } | null> {
  const userId = await getCurrentUserId();
  const seg = await prisma.tripSegment.findFirst({
    where: { calendarEventId: eventId, userId },
    select: { trip: { select: { id: true, title: true } } },
  });
  if (!seg?.trip) return null;
  return { tripId: seg.trip.id, title: seg.trip.title };
}
