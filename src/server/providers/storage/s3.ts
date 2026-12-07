import {
  S3Client,
  HeadObjectCommand,
  HeadBucketCommand,
  GetObjectCommand,
  PutObjectCommand,
  CopyObjectCommand,
  DeleteObjectCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { getKnowledgeEnv } from "@/lib/knowledge-env";
import { IngestionError } from "@/server/rag/errors";

export interface ObjectStorage {
  read(key: string, maxBytes: number): Promise<Buffer>;
  write(key: string, content: Buffer, mimeType: string): Promise<void>;
  delete(key: string): Promise<void>;
}

export function createS3Client(publicEndpoint = false) {
  const env = getKnowledgeEnv();
  return new S3Client({
    region: env.S3_REGION,
    endpoint: publicEndpoint
      ? (env.S3_PUBLIC_ENDPOINT ?? env.S3_ENDPOINT)
      : env.S3_ENDPOINT,
    forcePathStyle: !!env.S3_ENDPOINT,
    maxAttempts: 2,
    requestHandler: { connectionTimeout: 3000, requestTimeout: 10000 },
    ...(env.AWS_ACCESS_KEY_ID && env.AWS_SECRET_ACCESS_KEY
      ? {
          credentials: {
            accessKeyId: env.AWS_ACCESS_KEY_ID,
            secretAccessKey: env.AWS_SECRET_ACCESS_KEY,
            sessionToken: env.AWS_SESSION_TOKEN,
          },
        }
      : {}),
  });
}

export class S3Storage implements ObjectStorage {
  private client = createS3Client();
  private bucket = getKnowledgeEnv().S3_BUCKET;

  async health() {
    await this.client.send(new HeadBucketCommand({ Bucket: this.bucket }), {
      abortSignal: AbortSignal.timeout(5000),
    });
  }
  async presign(
    key: string,
    byteSize: number,
    mimeType: string,
    checksum: string,
  ) {
    const signer = createS3Client(true);
    try {
      const url = await getSignedUrl(
        signer,
        new PutObjectCommand({
          Bucket: this.bucket,
          Key: key,
          ContentLength: byteSize,
          ContentType: mimeType,
          ChecksumSHA256: checksum,
        }),
        {
          expiresIn: 300,
          signableHeaders: new Set([
            "content-length",
            "content-type",
            "x-amz-checksum-sha256",
          ]),
          unhoistableHeaders: new Set(["x-amz-checksum-sha256"]),
        },
      );
      return {
        url,
        method: "PUT" as const,
        headers: {
          "Content-Type": mimeType,
          "x-amz-checksum-sha256": checksum,
        },
      };
    } finally {
      signer.destroy();
    }
  }
  async promote(
    uploadKey: string,
    finalKey: string,
    byteSize: number,
    mimeType: string,
  ) {
    const signal = AbortSignal.timeout(15000);
    // A previous completion may have copied successfully before its DB transaction retried.
    try {
      const final = await this.client.send(
        new HeadObjectCommand({ Bucket: this.bucket, Key: finalKey }),
        { abortSignal: signal },
      );
      if (final.ContentLength === byteSize && final.ContentType === mimeType)
        return;
      throw new IngestionError(
        "UPLOAD_MISMATCH",
        "The uploaded file does not match its declared size or type.",
      );
    } catch (error) {
      if (!isMissingObject(error)) throw error;
    }
    let head;
    try {
      head = await this.client.send(
        new HeadObjectCommand({ Bucket: this.bucket, Key: uploadKey }),
        { abortSignal: signal },
      );
    } catch (error) {
      if (isMissingObject(error))
        throw new IngestionError(
          "UPLOAD_MISSING",
          "The upload has not finished. Upload the file and try again.",
        );
      throw error;
    }
    if (head.ContentLength !== byteSize || head.ContentType !== mimeType)
      throw new IngestionError(
        "UPLOAD_MISMATCH",
        "The uploaded file does not match its declared size or type.",
      );
    await this.client.send(
      new CopyObjectCommand({
        Bucket: this.bucket,
        Key: finalKey,
        CopySource: `${this.bucket}/${uploadKey.split("/").map(encodeURIComponent).join("/")}`,
        CopySourceIfMatch: head.ETag,
        MetadataDirective: "REPLACE",
        ContentType: mimeType,
      }),
      { abortSignal: signal },
    );
    await this.client.send(
      new DeleteObjectCommand({ Bucket: this.bucket, Key: uploadKey }),
      { abortSignal: signal },
    );
  }
  async read(key: string, maxBytes: number) {
    let result;
    try {
      result = await this.client.send(
        new GetObjectCommand({ Bucket: this.bucket, Key: key }),
        { abortSignal: AbortSignal.timeout(30000) },
      );
    } catch (error) {
      if (isMissingObject(error))
        throw new IngestionError(
          "MISSING_DOCUMENT",
          "The original document is missing. Delete this source and upload it again.",
        );
      throw error;
    }
    if (!result.Body)
      throw new IngestionError("EMPTY_DOCUMENT", "This document is empty.");
    if ((result.ContentLength ?? 0) > maxBytes) {
      result.Body.transformToWebStream()
        .cancel()
        .catch(() => {});
      throw new IngestionError(
        "TOO_LARGE",
        "This document exceeds the upload size limit.",
      );
    }
    const chunks: Uint8Array[] = [];
    let bytes = 0;
    for await (const chunk of result.Body as AsyncIterable<Uint8Array>) {
      bytes += chunk.byteLength;
      if (bytes > maxBytes)
        throw new IngestionError(
          "TOO_LARGE",
          "This document exceeds the upload size limit.",
        );
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  }
  async write(key: string, content: Buffer, mimeType: string) {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: content,
        ContentType: mimeType,
      }),
      { abortSignal: AbortSignal.timeout(15000) },
    );
  }
  async delete(key: string) {
    await this.client.send(
      new DeleteObjectCommand({ Bucket: this.bucket, Key: key }),
      { abortSignal: AbortSignal.timeout(10000) },
    );
  }
  close() {
    this.client.destroy();
  }
}

function isMissingObject(error: unknown) {
  return (
    typeof error === "object" &&
    error !== null &&
    (("$metadata" in error &&
      (error.$metadata as { httpStatusCode?: number })?.httpStatusCode ===
        404) ||
      ("name" in error &&
        ["NoSuchKey", "NotFound"].includes(String(error.name))))
  );
}

let storage: S3Storage | undefined;
export function getStorage() {
  return (storage ??= new S3Storage());
}
