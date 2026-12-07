import { randomUUID } from "node:crypto";
import {
  Prisma,
  type DocumentFormat,
  type KnowledgeSourceType,
} from "@/generated/prisma/client";
import { TenantRepository } from "@/server/repositories/tenant.repository";
import { getPrisma } from "@/lib/prisma";
import { AppError } from "@/lib/errors";
import type { KnowledgeJob, TextChunk } from "@/types/knowledge";

export class KnowledgeRepository extends TenantRepository {
  list() {
    return this.db.knowledgeSource.findMany({
      where: this.scope({}),
      orderBy: { createdAt: "desc" },
      take: 200,
    });
  }
  find(id: string) {
    return this.db.knowledgeSource.findFirst({ where: this.scope({ id }) });
  }
  create(data: {
    id: string;
    type: KnowledgeSourceType;
    title: string;
    fileName?: string;
    format: DocumentFormat;
    mimeType: string;
    byteSize: number;
    s3Key: string;
    uploadKey?: string;
    uploadExpiresAt?: Date;
  }) {
    return this.db.knowledgeSource.create({
      data: { ...data, organizationId: this.organizationId },
    });
  }
  async completeUpload(
    id: string,
    promote: (
      source: NonNullable<Awaited<ReturnType<KnowledgeRepository["find"]>>>,
    ) => Promise<void>,
  ) {
    return this.db.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "KnowledgeSource" WHERE "id" = ${id} AND "organizationId" = ${this.organizationId} FOR UPDATE`;
        const source = await tx.knowledgeSource.findFirst({
          where: this.scope({ id }),
        });
        if (!source) throw new AppError(404, "Knowledge source not found.");
        if (source.deletedAt)
          throw new AppError(409, "This source is being deleted.");
        if (source.uploadCompletedAt) return source;
        await promote(source);
        return tx.knowledgeSource.update({
          where: {
            id_organizationId: { id, organizationId: this.organizationId },
          },
          data: {
            uploadCompletedAt: new Date(),
            generation: { increment: 1 },
            status: "PENDING",
            error: null,
          },
        });
      },
      { timeout: 25000 },
    );
  }
  async retry(id: string) {
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "KnowledgeSource" WHERE "id" = ${id} AND "organizationId" = ${this.organizationId} FOR UPDATE`;
      const source = await tx.knowledgeSource.findFirst({
        where: this.scope({ id }),
      });
      if (!source) throw new AppError(404, "Knowledge source not found.");
      if (
        source.deletedAt ||
        !source.uploadCompletedAt ||
        !["READY", "FAILED"].includes(source.status)
      )
        throw new AppError(
          409,
          "Wait for processing to finish, or complete the file upload first.",
        );
      await tx.chunk.deleteMany({ where: this.scope({ sourceId: id }) });
      return tx.knowledgeSource.update({
        where: {
          id_organizationId: { id, organizationId: this.organizationId },
        },
        data: {
          generation: { increment: 1 },
          status: "PENDING",
          attempts: 0,
          error: null,
          chunkCount: 0,
          tokenCount: 0,
          lastDispatchedAt: null,
        },
      });
    });
  }
  async requestDelete(id: string) {
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "KnowledgeSource" WHERE "id" = ${id} AND "organizationId" = ${this.organizationId} FOR UPDATE`;
      const source = await tx.knowledgeSource.findFirst({
        where: this.scope({ id }),
      });
      if (!source) throw new AppError(404, "Knowledge source not found.");
      await tx.chunk.deleteMany({ where: this.scope({ sourceId: id }) });
      return tx.knowledgeSource.update({
        where: {
          id_organizationId: { id, organizationId: this.organizationId },
        },
        data: {
          deletedAt: source.deletedAt ?? new Date(),
          status: "DELETING",
          generation: { increment: 1 },
          error: null,
          attempts: 0,
          chunkCount: 0,
          tokenCount: 0,
          lastDispatchedAt: null,
        },
      });
    });
  }
  async claim(job: KnowledgeJob) {
    const result = await this.db.knowledgeSource.updateMany({
      where: this.scope({
        id: job.sourceId,
        generation: job.generation,
        ...(job.action === "delete"
          ? { deletedAt: { not: null }, status: "DELETING" }
          : {
              deletedAt: null,
              uploadCompletedAt: { not: null },
              status: { in: ["PENDING", "PROCESSING"] },
            }),
      }),
      data: {
        status: job.action === "delete" ? "DELETING" : "PROCESSING",
        attempts: { increment: 1 },
        error: null,
      },
    });
    return result.count ? this.find(job.sourceId) : null;
  }
  async publish(
    job: KnowledgeJob,
    chunks: TextChunk[],
    embeddings: number[][],
    model: string,
  ) {
    if (
      chunks.length !== embeddings.length ||
      embeddings.some(
        (vector) =>
          vector.length !== 1536 ||
          vector.some((n) => !Number.isFinite(n)) ||
          !vector.some((n) => n !== 0),
      )
    )
      throw new Error("Invalid embedding batch");
    return this.db.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "KnowledgeSource" WHERE "id" = ${job.sourceId} AND "organizationId" = ${this.organizationId} FOR UPDATE`;
        const source = await tx.knowledgeSource.findFirst({
          where: this.scope({
            id: job.sourceId,
            generation: job.generation,
            deletedAt: null,
            status: { in: ["PENDING", "PROCESSING"] },
          }),
        });
        if (!source) return false;
        await tx.chunk.deleteMany({
          where: this.scope({ sourceId: job.sourceId }),
        });
        for (let offset = 0; offset < chunks.length; offset += 25) {
          const values = chunks
            .slice(offset, offset + 25)
            .map(
              (chunk, index) =>
                Prisma.sql`(${randomUUID()}, ${this.organizationId}, ${job.sourceId}, ${job.generation}, ${chunk.position}, ${chunk.content}, ${chunk.tokenCount}, ${JSON.stringify(embeddings[offset + index])}::vector, ${JSON.stringify({ heading: chunk.heading, sourceTitle: source.title, format: source.format })}::jsonb)`,
            );
          await tx.$executeRaw(
            Prisma.sql`INSERT INTO "Chunk" ("id", "organizationId", "sourceId", "generation", "position", "content", "tokenCount", "embedding", "metadata") VALUES ${Prisma.join(values)}`,
          );
        }
        await tx.knowledgeSource.update({
          where: {
            id_organizationId: {
              id: job.sourceId,
              organizationId: this.organizationId,
            },
          },
          data: {
            status: "READY",
            error: null,
            chunkCount: chunks.length,
            tokenCount: chunks.reduce(
              (sum, chunk) => sum + chunk.tokenCount,
              0,
            ),
            embeddingModel: model,
          },
        });
        return true;
      },
      { timeout: 60000 },
    );
  }
  fail(job: KnowledgeJob, error: string, terminal: boolean) {
    return this.db.knowledgeSource.updateMany({
      where: this.scope({
        id: job.sourceId,
        generation: job.generation,
        status: { in: ["PENDING", "PROCESSING", "DELETING"] },
      }),
      data: {
        error,
        status: terminal
          ? "FAILED"
          : job.action === "delete"
            ? "DELETING"
            : "PENDING",
      },
    });
  }
  finishDelete(job: KnowledgeJob) {
    return this.db.knowledgeSource.deleteMany({
      where: this.scope({
        id: job.sourceId,
        generation: job.generation,
        deletedAt: { not: null },
      }),
    });
  }
  dispatched(job: KnowledgeJob) {
    return this.db.knowledgeSource.updateMany({
      where: this.scope({ id: job.sourceId, generation: job.generation }),
      data: { lastDispatchedAt: new Date() },
    });
  }
  uploadFailed(id: string) {
    return this.db.knowledgeSource.updateMany({
      where: this.scope({ id, uploadCompletedAt: null, deletedAt: null }),
      data: {
        status: "FAILED",
        error:
          "The document could not be stored. Delete this source and add it again.",
      },
    });
  }
}

// Infrastructure-only outbox scan: tenant IDs originate in persisted rows, never a request.
export const ingestionDispatchRepository = {
  pending() {
    return getPrisma().knowledgeSource.findMany({
      where: {
        OR: [
          {
            status: { in: ["PENDING", "PROCESSING"] },
            uploadCompletedAt: { not: null },
            deletedAt: null,
          },
          { status: "DELETING", deletedAt: { not: null } },
        ],
      },
      select: {
        id: true,
        organizationId: true,
        generation: true,
        deletedAt: true,
      },
      orderBy: { lastDispatchedAt: { sort: "asc", nulls: "first" } },
      take: 100,
    });
  },
  expireAbandoned() {
    return getPrisma().knowledgeSource.updateMany({
      where: {
        uploadCompletedAt: null,
        deletedAt: null,
        createdAt: { lt: new Date(Date.now() - 86400000) },
      },
      data: {
        status: "DELETING",
        deletedAt: new Date(),
        generation: { increment: 1 },
        lastDispatchedAt: null,
      },
    });
  },
};
