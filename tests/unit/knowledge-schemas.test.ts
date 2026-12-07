import { describe, expect, it } from "vitest";
import {
  fileFormat,
  uploadSchema,
  textSourceSchema,
  jobSchema,
} from "@/schemas/knowledge";
import { knowledgeEnvSchema } from "@/lib/knowledge-env";

describe("knowledge input boundaries", () => {
  it("accepts supported formats without trusting a client MIME type", () => {
    expect(
      uploadSchema.safeParse({
        title: "Guide",
        fileName: "guide.pdf",
        byteSize: 12,
        checksum: "a".repeat(43) + "=",
      }).success,
    ).toBe(true);
    expect(fileFormat("Policy.PDF")).toBe("PDF");
    expect(fileFormat("report.exe")).toBeNull();
    expect(
      uploadSchema.safeParse({
        title: "Guide",
        fileName: "guide.pdf",
        byteSize: 12,
        checksum: "a".repeat(43) + "=",
        mimeType: "application/pdf",
      }).success,
    ).toBe(false);
  });
  it.each(["../guide.pdf", "folder/guide.md", "script.exe", "file\x00.pdf"])(
    "rejects unsafe file name %s",
    (fileName) => {
      expect(
        uploadSchema.safeParse({
          title: "Guide",
          fileName,
          byteSize: 12,
          checksum: "a".repeat(43) + "=",
        }).success,
      ).toBe(false);
    },
  );
  it("rejects client tenant, object key, and status fields", () => {
    for (const extra of [
      { organizationId: "other" },
      { s3Key: "other/key" },
      { status: "READY" },
    ]) {
      expect(
        textSourceSchema.safeParse({ title: "Guide", text: "policy", ...extra })
          .success,
      ).toBe(false);
    }
  });
  it("bounds text, upload sizes, and job generations", () => {
    expect(
      textSourceSchema.safeParse({ title: "Guide", text: "x".repeat(100001) })
        .success,
    ).toBe(false);
    expect(
      uploadSchema.safeParse({
        title: "Guide",
        fileName: "guide.pdf",
        byteSize: 0,
        checksum: "a".repeat(43) + "=",
      }).success,
    ).toBe(false);
    expect(
      jobSchema.safeParse({
        organizationId: "org",
        sourceId: "source",
        generation: 0,
        action: "ingest",
      }).success,
    ).toBe(false);
  });
  it("requires paired storage credentials and defaults to 20 MB", () => {
    expect(
      knowledgeEnvSchema.parse({ S3_BUCKET: "knowledge" }).MAX_UPLOAD_MB,
    ).toBe(20);
    expect(
      knowledgeEnvSchema.safeParse({
        S3_BUCKET: "knowledge",
        AWS_ACCESS_KEY_ID: "only-one",
      }).success,
    ).toBe(false);
  });
});
