import { prisma } from "@/lib/prisma";

export interface NextTripSummary {
  tripId: string;
  title: string;
  kind: string;
  bookingRef: string | null;
  fileId: string | null;
  fileMime: string | null;
  isWithin24h: boolean;
  segment: {
    id: string;
    carrier: string;
    number: string;
    originCode: string;
    originCity: string;
    destCode: string;
    destCity: string;
    departAtIso: string;
    departTz: string;
    arriveAtIso: string;
    arriveTz: string;
    terminalDep: string | null;
    gateDep: string | null;
    seat: string | null;
  };
}

export async function getNextUpcomingTrip(
  userId: string,
  now: Date = new Date(),
  daysAhead = 7
): Promise<NextTripSummary | null> {
  const windowStart = new Date(now.getTime() - 2 * 60 * 60_000);
  const windowEnd = new Date(now.getTime() + daysAhead * 24 * 60 * 60_000);

  const segment = await prisma.tripSegment.findFirst({
    where: {
      userId,
      trip: { status: "active" },
      departAt: { gte: windowStart, lte: windowEnd },
    },
    orderBy: { departAt: "asc" },
    include: {
      trip: {
        include: {
          files: {
            where: { status: "attached" },
            select: { id: true, mime: true },
            orderBy: { createdAt: "desc" },
            take: 1,
          },
        },
      },
    },
  });

  if (!segment) return null;

  const msUntil = segment.departAt.getTime() - now.getTime();
  const isWithin24h = msUntil <= 24 * 60 * 60_000;

  return {
    tripId: segment.tripId,
    title: segment.trip.title,
    kind: segment.trip.kind,
    bookingRef: segment.trip.bookingRef,
    fileId: segment.trip.files[0]?.id ?? null,
    fileMime: segment.trip.files[0]?.mime ?? null,
    isWithin24h,
    segment: {
      id: segment.id,
      carrier: segment.carrier,
      number: segment.number,
      originCode: segment.originCode,
      originCity: segment.originCity,
      destCode: segment.destCode,
      destCity: segment.destCity,
      departAtIso: segment.departAt.toISOString(),
      departTz: segment.departTz,
      arriveAtIso: segment.arriveAt.toISOString(),
      arriveTz: segment.arriveTz,
      terminalDep: segment.terminalDep,
      gateDep: segment.gateDep,
      seat: segment.seat,
    },
  };
}

export async function listTrips(userId: string) {
  return prisma.trip.findMany({
    where: { userId },
    include: {
      segments: {
        orderBy: { order: "asc" },
      },
      files: {
        where: { status: "attached" },
        select: { id: true, fileName: true, mime: true, size: true },
        orderBy: { createdAt: "desc" },
      },
    },
    orderBy: { createdAt: "desc" },
  });
}

export async function getTripById(userId: string, tripId: string) {
  return prisma.trip.findFirst({
    where: { id: tripId, userId },
    include: {
      segments: {
        orderBy: { order: "asc" },
      },
      files: {
        where: { status: "attached" },
        select: { id: true, fileName: true, mime: true, size: true },
        orderBy: { createdAt: "desc" },
      },
    },
  });
}
