import "dotenv/config";
import {
  CreateBucketCommand,
  HeadBucketCommand,
  PutBucketLifecycleConfigurationCommand,
} from "@aws-sdk/client-s3";
import { createS3Client } from "@/server/providers/storage/s3";
import { getKnowledgeEnv } from "@/lib/knowledge-env";

const client = createS3Client();
const env = getKnowledgeEnv();
try {
  if (
    !env.S3_ENDPOINT ||
    !["localhost", "127.0.0.1", "storage"].includes(
      new URL(env.S3_ENDPOINT).hostname,
    )
  )
    throw new Error("Initialization is restricted to local storage.");
  try {
    await client.send(new HeadBucketCommand({ Bucket: env.S3_BUCKET }));
  } catch (error) {
    if (
      typeof error !== "object" ||
      error === null ||
      !("$metadata" in error) ||
      (error.$metadata as { httpStatusCode?: number }).httpStatusCode !== 404
    )
      throw error;
    await client.send(
      new CreateBucketCommand({
        Bucket: env.S3_BUCKET,
        ...(env.S3_REGION !== "us-east-1"
          ? {
              CreateBucketConfiguration: {
                LocationConstraint: env.S3_REGION as "eu-west-1",
              },
            }
          : {}),
      }),
    );
  }
  // Presigned uploads remain valid until expiry. Remove abandoned or replayed staging objects.
  await client.send(
    new PutBucketLifecycleConfigurationCommand({
      Bucket: env.S3_BUCKET,
      LifecycleConfiguration: {
        Rules: [
          {
            ID: "expire-staging-uploads",
            Status: "Enabled",
            Filter: { Prefix: "uploads/" },
            Expiration: { Days: 1 },
            AbortIncompleteMultipartUpload: { DaysAfterInitiation: 1 },
          },
        ],
      },
    }),
  );
  process.stdout.write("Local knowledge storage is ready.\n");
} catch {
  process.stderr.write(
    "Storage initialization failed. Check the endpoint, credentials, and bucket permissions.\n",
  );
  process.exitCode = 1;
} finally {
  client.destroy();
}
