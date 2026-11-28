import { z } from "zod";

export const LinkSummarySchema = z.object({
  bullets: z.array(z.string().trim().min(1).max(240)).min(3).max(5),
});

export const TidyMinutesSchema = z.object({
  decisions: z.string().max(2000).default(""),
  actionItems: z
    .array(
      z.object({
        text: z.string().trim().min(1).max(240),
        owner: z.string().max(80).nullable().optional(),
        due: z.string().max(40).nullable().optional(),
      })
    )
    .max(20)
    .default([]),
});

export const ExtractActionItemsSchema = z.object({
  items: z
    .array(
      z.object({
        text: z.string().trim().min(1).max(240),
        done: z.boolean().default(false),
      })
    )
    .max(15),
});
