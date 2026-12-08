import { z } from "zod";

export const providerNameSchema = z.enum(["openai", "gemini"]);
export const providerOrderSchema = z
  .array(providerNameSchema)
  .min(1)
  .max(2)
  .refine(
    (names) => new Set(names).size === names.length,
    "Providers must be unique.",
  );
export const chatSettingsSchema = z
  .object({ providerOrder: providerOrderSchema })
  .strict();
export const chatSchema = z
  .object({
    question: z.string().trim().min(1).max(2000),
    conversationId: z.string().min(1).max(100).optional(),
  })
  .strict();
