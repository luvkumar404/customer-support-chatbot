import { z } from "zod";
const schema = z.object({
  WIDGET_CHAT_LIMIT: z.coerce.number().int().min(1).max(1000).default(20),
  WIDGET_SESSION_LIMIT: z.coerce.number().int().min(1).max(1000).default(30),
  WIDGET_READ_LIMIT: z.coerce.number().int().min(1).max(1000).default(60),
  WIDGET_RATE_WINDOW_SECONDS: z.coerce
    .number()
    .int()
    .min(1)
    .max(3600)
    .default(60),
  WIDGET_TRUST_PROXY: z.enum(["true", "false"]).default("false"),
  WIDGET_RATE_PREFIX: z
    .string()
    .regex(/^[a-zA-Z0-9_-]+$/)
    .default("relay-widget"),
});
export function getWidgetEnv() {
  const result = schema.safeParse(process.env);
  if (!result.success)
    throw new Error(
      `Invalid widget configuration: ${result.error.issues.map((i) => i.path.join(".")).join(", ")}`,
    );
  return result.data;
}
