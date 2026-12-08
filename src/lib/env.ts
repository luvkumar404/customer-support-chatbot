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
  DB_POOL_MAX: z.coerce.number().int().min(1).max(50).default(8),
  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
    .default("info"),
});

export type Env = z.infer<typeof envSchema>;
export const authEnvSchema = z
  .object({
    AUTH_SECRET: z.string().min(32),
    AUTH_URL: z.url(),
    SMTP_URL: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z.url().optional(),
    ),
    EMAIL_FROM: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z.email().optional(),
    ),
  })
  .refine((value) => !value.SMTP_URL || !!value.EMAIL_FROM, {
    path: ["EMAIL_FROM"],
    message: "Required with SMTP_URL",
  });

export function getAuthEnv() {
  const result = authEnvSchema.safeParse(process.env);
  if (!result.success)
    throw new Error(
      `Invalid authentication environment: ${result.error.issues.map((issue) => issue.path.join(".")).join(", ")}. See .env.example.`,
    );
  return result.data;
}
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
