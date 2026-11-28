"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { assertDsaProblemOwner, requireDsaUserId } from "./ownership";
import { DateOnlyStringSchema, DSA_DIFFICULTIES } from "./schemas";
import { dsaParseDate } from "./time";
import { computeImportKey } from "./import-parser";

const SetManualRevisionDateSchema = z.object({
  problemId: z.string().uuid(),
  manualNextRevisionDate: DateOnlyStringSchema.nullable(),
});

/**
 * Sets or clears a manual next-revision date override on a DsaProblem.
 * Overridden automatically whenever a newer attempt is logged.
 */
export async function setManualRevisionDate(
  input: z.infer<typeof SetManualRevisionDateSchema>
) {
  const validated = SetManualRevisionDateSchema.parse(input);
  const userId = await requireDsaUserId();
  await assertDsaProblemOwner(userId, validated.problemId);

  const dateVal = validated.manualNextRevisionDate
    ? dsaParseDate(validated.manualNextRevisionDate)
    : null;

  await prisma.dsaProblem.update({
    where: { id: validated.problemId },
    data: { manualNextRevisionDate: dateVal },
  });

  revalidatePath("/dsa");
  revalidatePath("/dsa/problems");
  revalidatePath(`/dsa/problems/${validated.problemId}`);
  revalidatePath("/dsa/revision");
  revalidatePath("/dsa/topics");

  return {
    ok: true,
    manualNextRevisionDate: validated.manualNextRevisionDate,
  };
}

const CreateDsaProblemSchema = z.object({
  topicName: z.string().trim().min(1, "Topic is required").max(120),
  subtopic: z.string().trim().max(120).optional().default(""),
  title: z.string().trim().min(1, "Title is required").max(200),
  difficulty: z.enum(DSA_DIFFICULTIES).nullable().optional().default(null),
  sourceUrl: z
    .string()
    .trim()
    .max(500)
    .refine(
      (v) => v === "" || v.startsWith("http://") || v.startsWith("https://"),
      "URL must start with http:// or https://"
    )
    .optional()
    .default(""),
  platform: z.string().trim().max(60).optional().default(""),
  platformId: z.string().trim().max(80).nullable().optional().default(null),
  orderInTopic: z.number().int().min(0).optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).optional().default([]),
  importKey: z.string().trim().max(120).optional().default(""),
});

function inferPlatformFromUrl(url: string): string {
  const lower = url.toLowerCase();
  if (lower.includes("leetcode.com")) return "leetcode";
  if (lower.includes("codechef.com")) return "codechef";
  if (lower.includes("codeforces.com")) return "codeforces";
  if (lower.includes("geeksforgeeks.org")) return "gfg";
  if (lower.includes("hackerrank.com")) return "hackerrank";
  return "";
}

/**
 * Creates a single standalone DsaProblem without replacing or archiving the rest of the bank.
 */
export async function createDsaProblem(
  input: z.infer<typeof CreateDsaProblemSchema>
): Promise<{ ok: true; problemId: string } | { ok: false; error: string }> {
  const parsed = CreateDsaProblemSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid problem input",
    };
  }

  const data = parsed.data;
  const userId = await requireDsaUserId();
  const platform =
    data.platform || (data.sourceUrl ? inferPlatformFromUrl(data.sourceUrl) : "");

  const importKey = computeImportKey({
    importKey: data.importKey || null,
    platform: platform || null,
    platformId: data.platformId || null,
    topic: data.topicName,
    title: data.title,
  });

  const existing = await prisma.dsaProblem.findUnique({
    where: { userId_importKey: { userId, importKey } },
    select: { id: true, archived: true },
  });
  if (existing) {
    return {
      ok: false,
      error: existing.archived
        ? "This problem already exists in your archived bank."
        : "This problem already exists in your question bank.",
    };
  }

  const result = await prisma.$transaction(async (tx) => {
    const topics = await tx.dsaTopic.findMany({
      where: { userId },
      orderBy: { order: "asc" },
      select: { id: true, name: true, order: true },
    });

    const matchedTopic = topics.find(
      (t) => t.name.trim().toLowerCase() === data.topicName.toLowerCase()
    );

    let topicId: string;
    if (matchedTopic) {
      topicId = matchedTopic.id;
    } else {
      const nextTopicOrder =
        topics.length > 0 ? Math.max(...topics.map((t) => t.order)) + 1 : 1;
      const createdTopic = await tx.dsaTopic.create({
        data: {
          userId,
          name: data.topicName,
          order: nextTopicOrder,
        },
        select: { id: true },
      });
      topicId = createdTopic.id;
    }

    let orderInTopic = data.orderInTopic;
    if (orderInTopic === undefined) {
      const lastInTopic = await tx.dsaProblem.findFirst({
        where: { userId, topicId },
        orderBy: { orderInTopic: "desc" },
        select: { orderInTopic: true },
      });
      orderInTopic = (lastInTopic?.orderInTopic ?? 0) + 1;
    }

    const created = await tx.dsaProblem.create({
      data: {
        userId,
        topicId,
        subtopic: data.subtopic,
        title: data.title,
        difficulty: data.difficulty ?? null,
        sourceUrl: data.sourceUrl,
        platform,
        platformId: data.platformId || null,
        orderInTopic,
        tags: data.tags,
        importKey,
        archived: false,
      },
      select: { id: true },
    });

    return created;
  });

  revalidatePath("/dsa");
  revalidatePath("/dsa/problems");
  revalidatePath("/dsa/topics");
  revalidatePath("/dsa/revision");
  revalidatePath("/dsa/log");
  revalidatePath("/dsa/report");
  revalidatePath("/today");

  return { ok: true, problemId: result.id };
}
