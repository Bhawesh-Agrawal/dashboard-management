import { prisma } from "@/lib/prisma";
import { getNow } from "@/lib/clock";
import { buildRevisionQueue } from "./revision";
import { getUserTimezone } from "@/lib/timezone-server";
import { dsaParseDate, dsaToday } from "./time";
import type { DsaClassificationValue, DsaDifficultyValue } from "./schemas";

export interface DsaDueSummary {
  isConfigured: boolean;
  dueToday: number;
  overdue: number;
  topOverdue: string[];
}

export function computeDsaDueSummary(input: {
  hasSettings: boolean;
  problems: Array<{
    id: string;
    topicId: string;
    topicName: string;
    subtopic: string;
    title: string;
    difficulty: DsaDifficultyValue | null;
    sourceUrl: string;
    archived: boolean;
    lastClassification: DsaClassificationValue | null;
    intervalDays: number | null;
    consecutiveIndependent: number;
    nextRevisionDate: Date | string | null;
    manualNextRevisionDate: Date | string | null;
    attempts: Array<{
      attemptDate: Date | string;
      classification: DsaClassificationValue;
      isRevision: boolean;
    }>;
  }>;
  todayStr: string;
}): DsaDueSummary {
  const activeProblems = input.problems.filter((p) => !p.archived);
  const isConfigured = input.hasSettings || activeProblems.length > 0;
  if (!isConfigured) {
    return {
      isConfigured: false,
      dueToday: 0,
      overdue: 0,
      topOverdue: [],
    };
  }

  const queue = buildRevisionQueue(activeProblems, input.todayStr);
  return {
    isConfigured: true,
    dueToday: queue.dueToday.length,
    overdue: queue.overdue.length,
    topOverdue: queue.overdue.slice(0, 3).map((item) => item.title),
  };
}

/**
 * Pure server function returning dueToday, overdue, and top 3 overdue titles
 * for /today card and future morning briefs.
 * Uses indexed date filter on nextRevisionDate/manualNextRevisionDate so only
 * due/overdue problems (not the entire question bank + attempt history) are loaded.
 */
export async function getDsaDueSummary(
  userId: string,
  now: Date = getNow(),
  tz?: string
): Promise<DsaDueSummary> {
  const resolvedTz = tz ?? (await getUserTimezone(userId));
  const todayStr = dsaToday(now, resolvedTz);
  const todayDate = dsaParseDate(todayStr);

  const [settings, anyActiveProblem, dueProblems] = await Promise.all([
    prisma.dsaSettings.findUnique({
      where: { userId },
      select: { id: true },
    }),
    prisma.dsaProblem.findFirst({
      where: { userId, archived: false },
      select: { id: true },
    }),
    prisma.dsaProblem.findMany({
      where: {
        userId,
        archived: false,
        OR: [
          { manualNextRevisionDate: { lte: todayDate } },
          { manualNextRevisionDate: null, nextRevisionDate: { lte: todayDate } },
        ],
      },
      select: {
        id: true,
        topicId: true,
        subtopic: true,
        title: true,
        difficulty: true,
        sourceUrl: true,
        archived: true,
        lastClassification: true,
        intervalDays: true,
        consecutiveIndependent: true,
        nextRevisionDate: true,
        manualNextRevisionDate: true,
        topic: { select: { name: true } },
        attempts: {
          select: {
            attemptDate: true,
            classification: true,
            isRevision: true,
          },
        },
      },
    }),
  ]);

  const isConfigured = settings !== null || anyActiveProblem !== null;
  if (!isConfigured) {
    return {
      isConfigured: false,
      dueToday: 0,
      overdue: 0,
      topOverdue: [],
    };
  }

  return computeDsaDueSummary({
    hasSettings: true,
    problems: dueProblems.map((p) => ({
      id: p.id,
      topicId: p.topicId,
      topicName: p.topic.name,
      subtopic: p.subtopic,
      title: p.title,
      difficulty: p.difficulty,
      sourceUrl: p.sourceUrl,
      archived: p.archived,
      lastClassification: p.lastClassification,
      intervalDays: p.intervalDays,
      consecutiveIndependent: p.consecutiveIndependent,
      nextRevisionDate: p.nextRevisionDate,
      manualNextRevisionDate: p.manualNextRevisionDate,
      attempts: p.attempts,
    })),
    todayStr,
  });
}
