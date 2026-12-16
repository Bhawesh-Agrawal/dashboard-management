import { prisma } from "@/lib/prisma";
import { getNow } from "@/lib/clock";
import { requireDsaUserId } from "./ownership";
import { getUserTimezone } from "@/lib/timezone-server";
import { dsaToday } from "./time";
import type {
  DsaClassificationValue,
  DsaDifficultyValue,
  DsaPhase,
  DsaTopicStatusValue,
} from "./schemas";
import {
  computeDsaDashboard,
  resolveCurrentPhase,
  type DashboardInput,
  type DsaDashboardData,
} from "./dashboard-pure";

export { computeDsaDashboard, resolveCurrentPhase, type DashboardInput, type DsaDashboardData };

export async function getDsaDashboardData(
  explicitUserId?: string,
  tz?: string
): Promise<DsaDashboardData> {
  const userId = explicitUserId ?? (await requireDsaUserId());
  const resolvedTz = tz ?? (await getUserTimezone());
  const now = getNow();
  const todayStr = dsaToday(now, resolvedTz);

  const [settingsRow, topics, problems, sessions, recentAttempts] = await Promise.all([
    prisma.dsaSettings.findUnique({ where: { userId } }),
    prisma.dsaTopic.findMany({
      where: { userId },
      orderBy: { order: "asc" },
      select: { id: true, name: true, order: true, status: true },
    }),
    prisma.dsaProblem.findMany({
      where: { userId, archived: false },
      include: {
        topic: { select: { name: true } },
        attempts: { select: { classification: true } },
      },
    }),
    prisma.dsaSession.findMany({
      where: { userId },
      orderBy: { date: "desc" },
      take: 90,
      select: {
        date: true,
        durationMin: true,
        observations: true,
        _count: { select: { attempts: true } },
      },
    }),
    prisma.dsaAttempt.findMany({
      where: { userId },
      orderBy: { attemptedAt: "desc" },
      take: 8,
      include: {
        problem: {
          select: {
            title: true,
            topic: { select: { name: true } },
          },
        },
      },
    }),
  ]);

  const parsedPhases = Array.isArray(settingsRow?.phases)
    ? (settingsRow.phases as unknown as DsaPhase[])
    : [];
  const parsedTodayProblemIds = Array.isArray(settingsRow?.todayProblemIds)
    ? settingsRow.todayProblemIds.filter((id): id is string => typeof id === "string")
    : null;

  return computeDsaDashboard({
    now,
    todayStr,
    settings: settingsRow
      ? {
          programmeStartDate: settingsRow.programmeStartDate,
          programmeLengthDays: settingsRow.programmeLengthDays,
          phases: parsedPhases,
          currentTopicId: settingsRow.currentTopicId,
          todayProblemIds: parsedTodayProblemIds,
          lastBackupAt: settingsRow.lastBackupAt,
        }
      : null,
    topics,
    problems: problems.map((p) => ({
      id: p.id,
      topicId: p.topicId,
      topicName: p.topic.name,
      subtopic: p.subtopic,
      title: p.title,
      difficulty: p.difficulty,
      sourceUrl: p.sourceUrl,
      orderInTopic: p.orderInTopic,
      archived: p.archived,
      lastClassification: p.lastClassification,
      nextRevisionDate: p.nextRevisionDate,
      manualNextRevisionDate: p.manualNextRevisionDate,
      attempts: p.attempts,
    })),
    sessions: sessions.map((s) => ({
      date: s.date,
      hasActivity:
        s._count.attempts > 0 || s.durationMin !== null || Boolean(s.observations),
    })),
    recentAttempts: recentAttempts.map((a) => ({
      id: a.id,
      problemId: a.problemId,
      problemTitle: a.problem.title,
      topicName: a.problem.topic.name,
      attemptDate: a.attemptDate,
      classification: a.classification,
      timeSpentMin: a.timeSpentMin,
      confidence: a.confidence,
      isRevision: a.isRevision,
    })),
  });
}
