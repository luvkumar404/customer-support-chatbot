import { z } from "zod";

export const envSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  DATABASE_URL: z
    .url()
    .refine(
      (value) => /^postgres(ql)?:/.test(value),
      "Must be a PostgreSQL URL",
    ),
  REDIS_URL: z
    .url()
    .refine((value) => /^rediss?:/.test(value), "Must be a Redis URL"),
  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
    .default("info"),
});

export type Env = z.infer<typeof envSchema>;
let cached: Env | undefined;

// Lazy validation lets Next.js compile without contacting runtime infrastructure.
export function getEnv(): Env {
  if (cached) return cached;
  const result = envSchema.safeParse(process.env);
  if (!result.success) {
    const fields = result.error.issues
      .map((issue) => issue.path.join("."))
      .join(", ");
    throw new Error(
      `Invalid environment variables: ${fields}. See .env.example.`,
    );
  }
  cached = result.data;
  return cached;
}
