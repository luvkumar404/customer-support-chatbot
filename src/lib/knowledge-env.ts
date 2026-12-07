import { z } from "zod";

const optionalString = z.preprocess(
  (value) => (value === "" ? undefined : value),
  z.string().optional(),
);
const optionalUrl = z.preprocess(
  (value) => (value === "" ? undefined : value),
  z.url().optional(),
);
export const knowledgeEnvSchema = z
  .object({
    S3_BUCKET: z.string().min(3),
    S3_REGION: z.string().default("us-east-1"),
    S3_ENDPOINT: optionalUrl,
    S3_PUBLIC_ENDPOINT: optionalUrl,
    AWS_ACCESS_KEY_ID: optionalString,
    AWS_SECRET_ACCESS_KEY: optionalString,
    AWS_SESSION_TOKEN: optionalString,
    OPENAI_API_KEY: optionalString,
    OPENAI_BASE_URL: z.url().default("https://api.openai.com/v1"),
    EMBEDDING_MODEL: z
      .enum(["text-embedding-3-small", "text-embedding-3-large"])
      .default("text-embedding-3-small"),
    MAX_UPLOAD_MB: z.coerce.number().int().min(1).max(100).default(20),
    MAX_SOURCE_CHUNKS: z.coerce.number().int().min(1).max(5000).default(1000),
    WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(8).default(2),
    WORKER_PORT: z.coerce.number().int().min(1).max(65535).default(3002),
    QUEUE_PREFIX: z
      .string()
      .regex(/^[a-zA-Z0-9_-]+$/)
      .default("relay"),
  })
  .refine(
    (value) => !!value.AWS_ACCESS_KEY_ID === !!value.AWS_SECRET_ACCESS_KEY,
    {
      path: ["AWS_SECRET_ACCESS_KEY"],
      message:
        "Provide both access key and secret, or use the AWS credential chain.",
    },
  );

export function getKnowledgeEnv() {
  const result = knowledgeEnvSchema.safeParse(process.env);
  if (!result.success)
    throw new Error(
      `Invalid knowledge configuration: ${result.error.issues.map((issue) => issue.path.join(".")).join(", ")}. See .env.example.`,
    );
  return result.data;
}
