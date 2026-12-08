import { z } from "zod";
import { providerOrderSchema } from "@/schemas/chat";

const key = z.preprocess(
  (v) => (v === "" ? undefined : v),
  z.string().optional(),
);
export const chatEnvSchema = z.object({
  OPENAI_API_KEY: key,
  OPENAI_BASE_URL: z.url().default("https://api.openai.com/v1"),
  OPENAI_CHAT_MODEL: z.string().min(1).default("gpt-4.1-mini"),
  GOOGLE_GENERATIVE_AI_API_KEY: key,
  GOOGLE_GENERATIVE_AI_BASE_URL: z
    .url()
    .default("https://generativelanguage.googleapis.com/v1beta"),
  GEMINI_CHAT_MODEL: z.string().min(1).default("gemini-3.8-flash"),
  CHAT_PROVIDER_ORDER: z
    .string()
    .default("openai,gemini")
    .transform((v) => v.split(",").map((s) => s.trim()))
    .pipe(providerOrderSchema),
  RAG_SIMILARITY_THRESHOLD: z.coerce.number().min(0).max(1).default(0.4),
  RAG_TOP_K: z.coerce.number().int().min(1).max(8).default(6),
  CHAT_PROVIDER_TIMEOUT_MS: z.coerce
    .number()
    .int()
    .min(100)
    .max(30000)
    .default(10000),
  CHAT_MAX_OUTPUT_TOKENS: z.coerce
    .number()
    .int()
    .min(64)
    .max(2048)
    .default(1024),
});
export function getChatEnv() {
  const result = chatEnvSchema.safeParse(process.env);
  if (!result.success)
    throw new Error(
      `Invalid chat configuration: ${result.error.issues.map((i) => i.path.join(".")).join(", ")}. See .env.example.`,
    );
  return result.data;
}
