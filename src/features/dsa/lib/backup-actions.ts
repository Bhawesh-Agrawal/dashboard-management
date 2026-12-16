"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { getNow } from "@/lib/clock";
import { requireDsaUserId } from "./ownership";
import {
  DSA_BACKUP_SCHEMA_VERSION,
  validateBackupPayload,
  type DsaBackupPayload,
} from "./backup-schema";
import { getUserTimezone } from "@/lib/timezone-server";
import { dsaDateStr, dsaParseDate, dsaToday } from "./time";
import { invalidateActivityStreakCache } from "@/features/routines/lib/streaks";
import type { Prisma } from "@prisma/client";
import type { DsaPhase } from "./schemas";

function revalidateAllDsaPaths() {
  revalidatePath("/dsa");
  revalidatePath("/dsa/topics");
  revalidatePath("/dsa/problems");
  revalidatePath("/dsa/revision");
  revalidatePath("/dsa/log");
  revalidatePath("/dsa/report");
  revalidatePath("/dsa/contests");
  revalidatePath("/dsa/settings");
  revalidatePath("/today");
}

/**
 * Exports all DSA tables for the authenticated user as one JSON payload
 * and updates DsaSettings.lastBackupAt.
 */
export async function exportDsaBackup(): Promise<{
  ok: true;
  backup: DsaBackupPayload;
}> {
  const userId = await requireDsaUserId();
  const now = getNow();
  const tz = await getUserTimezone();
  const todayDate = dsaParseDate(dsaToday(now, tz));

  const [settingsRow, topics, problems, attempts, sessions, contests] = await Promise.all([
    prisma.dsaSettings.upsert({
      where: { userId },
      update: { lastBackupAt: now },
      create: {
        userId,
        programmeStartDate: todayDate,
        programmeLengthDays: 90,
        phases: [],
        lastBackupAt: now,
      },
    }),
    prisma.dsaTopic.findMany({ where: { userId }, orderBy: { order: "asc" } }),
    prisma.dsaProblem.findMany({
      where: { userId },
      orderBy: [{ topicId: "asc" }, { orderInTopic: "asc" }],
    }),
    prisma.dsaAttempt.findMany({ where: { userId }, orderBy: { attemptedAt: "asc" } }),
    prisma.dsaSession.findMany({ where: { userId }, orderBy: { date: "asc" } }),
    prisma.dsaContest.findMany({ where: { userId }, orderBy: { date: "asc" } }),
  ]);

  const backup: DsaBackupPayload = {
    schemaVersion: DSA_BACKUP_SCHEMA_VERSION,
    exportedAt: now.toISOString(),
    data: {
      settings: settingsRow
        ? {
            id: settingsRow.id,
            programmeStartDate: dsaDateStr(settingsRow.programmeStartDate),
            programmeLengthDays: settingsRow.programmeLengthDays,
            phases: Array.isArray(settingsRow.phases)
              ? (settingsRow.phases as unknown as DsaPhase[])
              : [],
            currentTopicId: settingsRow.currentTopicId,
            lastBackupAt: settingsRow.lastBackupAt
              ? settingsRow.lastBackupAt.toISOString()
              : null,
          }
        : null,
      topics: topics.map((t) => ({
        id: t.id,
        name: t.name,
        order: t.order,
        status: t.status,
      })),
      problems: problems.map((p) => ({
        id: p.id,
        topicId: p.topicId,
        subtopic: p.subtopic,
        title: p.title,
        difficulty: p.difficulty,
        sourceUrl: p.sourceUrl,
        platform: p.platform,
        platformId: p.platformId,
        orderInTopic: p.orderInTopic,
        tags: p.tags,
        importKey: p.importKey,
        archived: p.archived,
        lastClassification: p.lastClassification,
        lastAttemptAt: p.lastAttemptAt ? p.lastAttemptAt.toISOString() : null,
        intervalDays: p.intervalDays,
        consecutiveIndependent: p.consecutiveIndependent,
        nextRevisionDate: p.nextRevisionDate ? dsaDateStr(p.nextRevisionDate) : null,
        manualNextRevisionDate: p.manualNextRevisionDate
          ? dsaDateStr(p.manualNextRevisionDate)
          : null,
      })),
      attempts: attempts.map((a) => ({
        id: a.id,
        problemId: a.problemId,
        attemptedAt: a.attemptedAt.toISOString(),
        attemptDate: dsaDateStr(a.attemptDate),
        classification: a.classification,
        timeSpentMin: a.timeSpentMin,
        confidence: a.confidence,
        isRevision: a.isRevision,
        helpType: a.helpType,
        initialApproach: a.initialApproach,
        finalApproach: a.finalApproach,
        mistakes: a.mistakes,
        mistakeTags: a.mistakeTags,
        timeComplexity: a.timeComplexity,
        spaceComplexity: a.spaceComplexity,
        observation: a.observation,
        sessionId: a.sessionId,
        clientRequestId: a.clientRequestId,
      })),
      sessions: sessions.map((s) => ({
        id: s.id,
        date: dsaDateStr(s.date),
        durationMin: s.durationMin,
        observations: s.observations,
        nextSessionAvailabilityMin: s.nextSessionAvailabilityMin,
        nextSessionNote: s.nextSessionNote,
      })),
      contests: contests.map((c) => ({
        id: c.id,
        platform: c.platform,
        name: c.name,
        date: dsaDateStr(c.date),
        problemsAttempted: c.problemsAttempted,
        problemsSolved: c.problemsSolved,
        rankOrRating: c.rankOrRating,
        upsolveProblems: c.upsolveProblems,
        conceptsMissed: c.conceptsMissed,
      })),
    },
  };

  revalidatePath("/dsa");
  revalidatePath("/dsa/settings");

  return { ok: true, backup };
}

const RestoreRequestSchema = z.object({
  rawPayload: z.unknown(),
  mode: z.enum(["merge", "replace"]),
  confirmationText: z.string().optional(),
});

/**
 * Restores a validated DSA backup in a single atomic transaction.
 * Preserves all record IDs while binding ownership to the authenticated userId.
 */
export async function restoreDsaBackup(
  input: z.infer<typeof RestoreRequestSchema>
): Promise<{
  ok: boolean;
  error?: string;
  restored?: {
    topics: number;
    problems: number;
    attempts: number;
    sessions: number;
    contests: number;
  };
}> {
  const req = RestoreRequestSchema.parse(input);
  const userId = await requireDsaUserId();

  if (req.mode === "replace" && req.confirmationText !== "REPLACE") {
    return { ok: false, error: 'Type "REPLACE" to confirm replacing all DSA data.' };
  }

  const check = validateBackupPayload(req.rawPayload);
  if (!check.ok) {
    return { ok: false, error: check.error };
  }

  const { data } = check.payload;

  await prisma.$transaction(
    async (tx) => {
      if (req.mode === "replace") {
      await tx.dsaAttempt.deleteMany({ where: { userId } });
      await tx.dsaProblem.deleteMany({ where: { userId } });
      await tx.dsaTopic.deleteMany({ where: { userId } });
      await tx.dsaSession.deleteMany({ where: { userId } });
      await tx.dsaContest.deleteMany({ where: { userId } });
      await tx.dsaSettings.deleteMany({ where: { userId } });

      if (data.topics.length > 0) {
        await tx.dsaTopic.createMany({
          data: data.topics.map((t) => ({
            id: t.id,
            userId,
            name: t.name,
            order: t.order,
            status: t.status,
          })),
        });
      }

      if (data.sessions.length > 0) {
        await tx.dsaSession.createMany({
          data: data.sessions.map((s) => ({
            id: s.id,
            userId,
            date: dsaParseDate(s.date),
            durationMin: s.durationMin,
            observations: s.observations,
            nextSessionAvailabilityMin: s.nextSessionAvailabilityMin,
            nextSessionNote: s.nextSessionNote,
          })),
        });
      }

      if (data.problems.length > 0) {
        await tx.dsaProblem.createMany({
          data: data.problems.map((p) => ({
            id: p.id,
            userId,
            topicId: p.topicId,
            subtopic: p.subtopic,
            title: p.title,
            difficulty: p.difficulty,
            sourceUrl: p.sourceUrl,
            platform: p.platform,
            platformId: p.platformId,
            orderInTopic: p.orderInTopic,
            tags: p.tags,
            importKey: p.importKey,
            archived: p.archived,
            lastClassification: p.lastClassification,
            lastAttemptAt: p.lastAttemptAt ? new Date(p.lastAttemptAt) : null,
            intervalDays: p.intervalDays,
            consecutiveIndependent: p.consecutiveIndependent,
            nextRevisionDate: p.nextRevisionDate ? dsaParseDate(p.nextRevisionDate) : null,
            manualNextRevisionDate: p.manualNextRevisionDate
              ? dsaParseDate(p.manualNextRevisionDate)
              : null,
          })),
        });
      }

      if (data.attempts.length > 0) {
        await tx.dsaAttempt.createMany({
          data: data.attempts.map((a) => ({
            id: a.id,
            userId,
            problemId: a.problemId,
            attemptedAt: new Date(a.attemptedAt),
            attemptDate: dsaParseDate(a.attemptDate),
            classification: a.classification,
            timeSpentMin: a.timeSpentMin,
            confidence: a.confidence,
            isRevision: a.isRevision,
            helpType: a.helpType,
            initialApproach: a.initialApproach,
            finalApproach: a.finalApproach,
            mistakes: a.mistakes,
            mistakeTags: a.mistakeTags,
            timeComplexity: a.timeComplexity,
            spaceComplexity: a.spaceComplexity,
            observation: a.observation,
            sessionId: a.sessionId,
            clientRequestId: a.clientRequestId,
          })),
        });
      }

      if (data.contests.length > 0) {
        await tx.dsaContest.createMany({
          data: data.contests.map((c) => ({
            id: c.id,
            userId,
            platform: c.platform,
            name: c.name,
            date: dsaParseDate(c.date),
            problemsAttempted: c.problemsAttempted,
            problemsSolved: c.problemsSolved,
            rankOrRating: c.rankOrRating,
            upsolveProblems: c.upsolveProblems,
            conceptsMissed: c.conceptsMissed,
          })),
        });
      }

      if (data.settings) {
        await tx.dsaSettings.create({
          data: {
            id: data.settings.id,
            userId,
            programmeStartDate: dsaParseDate(data.settings.programmeStartDate),
            programmeLengthDays: data.settings.programmeLengthDays,
            phases: data.settings.phases,
            currentTopicId: data.settings.currentTopicId,
            lastBackupAt: data.settings.lastBackupAt
              ? new Date(data.settings.lastBackupAt)
              : null,
          },
        });
      }
      return;
    }

    // Merge mode: pre-fetch existing rows in parallel (5 queries total) and batch writes
    const [existingTopics, existingSessions, existingProblems, existingAttempts, existingContests] =
      await Promise.all([
        typeof tx.dsaTopic?.findMany === "function"
          ? tx.dsaTopic.findMany({ where: { userId }, select: { id: true, name: true } })
          : prisma.dsaTopic.findMany({ where: { userId }, select: { id: true, name: true } }),
        typeof tx.dsaSession?.findMany === "function"
          ? tx.dsaSession.findMany({ where: { userId }, select: { id: true, date: true } })
          : prisma.dsaSession.findMany({ where: { userId }, select: { id: true, date: true } }),
        typeof tx.dsaProblem?.findMany === "function"
          ? tx.dsaProblem.findMany({ where: { userId }, select: { id: true, importKey: true } })
          : prisma.dsaProblem.findMany({ where: { userId }, select: { id: true, importKey: true } }),
        typeof tx.dsaAttempt?.findMany === "function"
          ? tx.dsaAttempt.findMany({ where: { userId }, select: { id: true } })
          : prisma.dsaAttempt.findMany({ where: { userId }, select: { id: true } }),
        typeof tx.dsaContest?.findMany === "function"
          ? tx.dsaContest.findMany({ where: { userId }, select: { id: true } })
          : prisma.dsaContest.findMany({ where: { userId }, select: { id: true } }),
      ]);

    const topicIdSet = new Set(existingTopics.map((t) => t.id));
    const topicByName = new Map(existingTopics.map((t) => [t.name, t.id]));
    const topicIdMap = new Map<string, string>();
    const topicsToCreate: Prisma.DsaTopicCreateManyInput[] = [];
    const topicUpdates: Array<() => Promise<unknown>> = [];

    for (const t of data.topics) {
      if (topicIdSet.has(t.id)) {
        topicIdMap.set(t.id, t.id);
        topicUpdates.push(() =>
          tx.dsaTopic.update({
            where: { id: t.id },
            data: { name: t.name, order: t.order, status: t.status },
          })
        );
      } else {
        const matchedId = topicByName.get(t.name);
        if (matchedId) {
          topicIdMap.set(t.id, matchedId);
          topicUpdates.push(() =>
            tx.dsaTopic.update({
              where: { id: matchedId },
              data: { order: t.order, status: t.status },
            })
          );
        } else {
          topicIdMap.set(t.id, t.id);
          topicsToCreate.push({
            id: t.id,
            userId,
            name: t.name,
            order: t.order,
            status: t.status,
          });
        }
      }
    }
    if (topicsToCreate.length > 0) {
      await tx.dsaTopic.createMany({ data: topicsToCreate, skipDuplicates: true });
    }
    if (topicUpdates.length > 0) {
      await Promise.all(topicUpdates.map((fn) => fn()));
    }

    const sessionIdSet = new Set(existingSessions.map((s) => s.id));
    const sessionByDate = new Map(
      existingSessions.map((s) => [s.date.toISOString(), s.id])
    );
    const sessionIdMap = new Map<string, string>();
    const sessionsToCreate: Prisma.DsaSessionCreateManyInput[] = [];
    const sessionUpdates: Array<() => Promise<unknown>> = [];

    for (const s of data.sessions) {
      const dateObj = dsaParseDate(s.date);
      if (sessionIdSet.has(s.id)) {
        sessionIdMap.set(s.id, s.id);
        sessionUpdates.push(() =>
          tx.dsaSession.update({
            where: { id: s.id },
            data: {
              date: dateObj,
              durationMin: s.durationMin,
              observations: s.observations,
              nextSessionAvailabilityMin: s.nextSessionAvailabilityMin,
              nextSessionNote: s.nextSessionNote,
            },
          })
        );
      } else {
        const matchedId = sessionByDate.get(dateObj.toISOString());
        if (matchedId) {
          sessionIdMap.set(s.id, matchedId);
          sessionUpdates.push(() =>
            tx.dsaSession.update({
              where: { id: matchedId },
              data: {
                durationMin: s.durationMin,
                observations: s.observations,
                nextSessionAvailabilityMin: s.nextSessionAvailabilityMin,
                nextSessionNote: s.nextSessionNote,
              },
            })
          );
        } else {
          sessionIdMap.set(s.id, s.id);
          sessionsToCreate.push({
            id: s.id,
            userId,
            date: dateObj,
            durationMin: s.durationMin,
            observations: s.observations,
            nextSessionAvailabilityMin: s.nextSessionAvailabilityMin,
            nextSessionNote: s.nextSessionNote,
          });
        }
      }
    }
    if (sessionsToCreate.length > 0) {
      await tx.dsaSession.createMany({ data: sessionsToCreate, skipDuplicates: true });
    }
    if (sessionUpdates.length > 0) {
      await Promise.all(sessionUpdates.map((fn) => fn()));
    }

    const problemIdSet = new Set(existingProblems.map((p) => p.id));
    const problemByKey = new Map(existingProblems.map((p) => [p.importKey, p.id]));
    const problemIdMap = new Map<string, string>();
    const problemsToCreate: Prisma.DsaProblemCreateManyInput[] = [];
    const problemUpdates: Array<() => Promise<unknown>> = [];

    for (const p of data.problems) {
      const resolvedTopicId = topicIdMap.get(p.topicId) ?? p.topicId;
      const problemFields = {
        topicId: resolvedTopicId,
        subtopic: p.subtopic,
        title: p.title,
        difficulty: p.difficulty,
        sourceUrl: p.sourceUrl,
        platform: p.platform,
        platformId: p.platformId,
        orderInTopic: p.orderInTopic,
        tags: p.tags,
        importKey: p.importKey,
        archived: p.archived,
        lastClassification: p.lastClassification,
        lastAttemptAt: p.lastAttemptAt ? new Date(p.lastAttemptAt) : null,
        intervalDays: p.intervalDays,
        consecutiveIndependent: p.consecutiveIndependent,
        nextRevisionDate: p.nextRevisionDate ? dsaParseDate(p.nextRevisionDate) : null,
        manualNextRevisionDate: p.manualNextRevisionDate
          ? dsaParseDate(p.manualNextRevisionDate)
          : null,
      };
      const matchedId = problemIdSet.has(p.id) ? p.id : problemByKey.get(p.importKey);
      if (matchedId) {
        problemIdMap.set(p.id, matchedId);
        problemUpdates.push(() =>
          tx.dsaProblem.update({
            where: { id: matchedId },
            data: problemFields,
          })
        );
      } else {
        problemIdMap.set(p.id, p.id);
        problemsToCreate.push({
          id: p.id,
          userId,
          ...problemFields,
        });
      }
    }
    if (problemsToCreate.length > 0) {
      await tx.dsaProblem.createMany({ data: problemsToCreate, skipDuplicates: true });
    }
    if (problemUpdates.length > 0) {
      await Promise.all(problemUpdates.map((fn) => fn()));
    }

    const attemptIdSet = new Set(existingAttempts.map((a) => a.id));
    const attemptsToCreate: Prisma.DsaAttemptCreateManyInput[] = [];
    const attemptUpdates: Array<() => Promise<unknown>> = [];

    for (const a of data.attempts) {
      const resolvedProblemId = problemIdMap.get(a.problemId) ?? a.problemId;
      const resolvedSessionId = a.sessionId
        ? sessionIdMap.get(a.sessionId) ?? a.sessionId
        : null;
      const attemptFields = {
        problemId: resolvedProblemId,
        attemptedAt: new Date(a.attemptedAt),
        attemptDate: dsaParseDate(a.attemptDate),
        classification: a.classification,
        timeSpentMin: a.timeSpentMin,
        confidence: a.confidence,
        isRevision: a.isRevision,
        helpType: a.helpType,
        initialApproach: a.initialApproach,
        finalApproach: a.finalApproach,
        mistakes: a.mistakes,
        mistakeTags: a.mistakeTags,
        timeComplexity: a.timeComplexity,
        spaceComplexity: a.spaceComplexity,
        observation: a.observation,
        sessionId: resolvedSessionId,
        clientRequestId: a.clientRequestId,
      };
      if (attemptIdSet.has(a.id)) {
        attemptUpdates.push(() =>
          tx.dsaAttempt.update({
            where: { id: a.id },
            data: attemptFields,
          })
        );
      } else {
        attemptsToCreate.push({
          id: a.id,
          userId,
          ...attemptFields,
        });
      }
    }
    if (attemptsToCreate.length > 0) {
      await tx.dsaAttempt.createMany({ data: attemptsToCreate, skipDuplicates: true });
    }
    if (attemptUpdates.length > 0) {
      await Promise.all(attemptUpdates.map((fn) => fn()));
    }

    const contestIdSet = new Set(existingContests.map((c) => c.id));
    const contestsToCreate: Prisma.DsaContestCreateManyInput[] = [];
    const contestUpdates: Array<() => Promise<unknown>> = [];

    for (const c of data.contests) {
      const contestFields = {
        platform: c.platform,
        name: c.name,
        date: dsaParseDate(c.date),
        problemsAttempted: c.problemsAttempted,
        problemsSolved: c.problemsSolved,
        rankOrRating: c.rankOrRating,
        upsolveProblems: c.upsolveProblems,
        conceptsMissed: c.conceptsMissed,
      };
      if (contestIdSet.has(c.id)) {
        contestUpdates.push(() =>
          tx.dsaContest.update({
            where: { id: c.id },
            data: contestFields,
          })
        );
      } else {
        contestsToCreate.push({
          id: c.id,
          userId,
          ...contestFields,
        });
      }
    }
    if (contestsToCreate.length > 0) {
      await tx.dsaContest.createMany({ data: contestsToCreate, skipDuplicates: true });
    }
    if (contestUpdates.length > 0) {
      await Promise.all(contestUpdates.map((fn) => fn()));
    }

    if (data.settings) {
      const resolvedCurrentTopic = data.settings.currentTopicId
        ? topicIdMap.get(data.settings.currentTopicId) ?? data.settings.currentTopicId
        : null;
      await tx.dsaSettings.upsert({
        where: { userId },
        update: {
          programmeStartDate: dsaParseDate(data.settings.programmeStartDate),
          programmeLengthDays: data.settings.programmeLengthDays,
          phases: data.settings.phases,
          currentTopicId: resolvedCurrentTopic,
        },
        create: {
          id: data.settings.id,
          userId,
          programmeStartDate: dsaParseDate(data.settings.programmeStartDate),
          programmeLengthDays: data.settings.programmeLengthDays,
          phases: data.settings.phases,
          currentTopicId: resolvedCurrentTopic,
          lastBackupAt: data.settings.lastBackupAt
            ? new Date(data.settings.lastBackupAt)
            : null,
        },
      });
    }
  },
    { maxWait: 10_000, timeout: 60_000 }
  );

  invalidateActivityStreakCache(userId);
  revalidateAllDsaPaths();

  return {
    ok: true,
    restored: {
      topics: data.topics.length,
      problems: data.problems.length,
      attempts: data.attempts.length,
      sessions: data.sessions.length,
      contests: data.contests.length,
    },
  };
}
