import { z } from "zod";
const schema = z.object({
  SOCKET_PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  SOCKET_HOST: z.string().default("127.0.0.1"),
  SOCKET_PUBLIC_URL: z.url().default("http://localhost:3001"),
  SOCKET_REDIS_PREFIX: z
    .string()
    .regex(/^[a-zA-Z0-9_-]+$/)
    .default("relay-live"),
});
export function getLiveEnv() {
  const result = schema.safeParse(process.env);
  if (!result.success)
    throw new Error(
      `Invalid realtime configuration: ${result.error.issues.map((i) => i.path.join(".")).join(", ")}`,
    );
  return result.data;
}
