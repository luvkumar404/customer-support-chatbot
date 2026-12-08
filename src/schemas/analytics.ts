import { z } from "zod";

export const analyticsRangeSchema = z
  .object({
    from: z.iso.date(),
    to: z.iso.date(),
  })
  .strict()
  .refine(
    ({ from, to }) =>
      from <= to &&
      Date.parse(to) - Date.parse(from) <= 365 * 86400000 &&
      to <= new Date().toISOString().slice(0, 10),
    "Choose up to 366 days ending today or earlier.",
  );
export function defaultAnalyticsRange() {
  const to = new Date();
  return {
    from: new Date(to.getTime() - 29 * 86400000).toISOString().slice(0, 10),
    to: to.toISOString().slice(0, 10),
  };
}
export const csatSchema = z
  .object({
    conversationId: z.string().min(1).max(100),
    score: z.number().int().min(1).max(5),
    comment: z.string().trim().max(1000).default(""),
  })
  .strict();
export const closeConversationSchema = z
  .object({ conversationId: z.string().min(1).max(100) })
  .strict();
export type AnalyticsRange = z.infer<typeof analyticsRangeSchema>;
