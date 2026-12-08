CREATE TYPE "ConversationStatus" AS ENUM ('AI', 'WAITING_HUMAN', 'HUMAN', 'CLOSED');
CREATE TYPE "MessageRole" AS ENUM ('CUSTOMER', 'AI', 'AGENT', 'SYSTEM');

CREATE TABLE "Conversation" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "organizationId" TEXT NOT NULL,
  "createdById" TEXT NOT NULL,
  "status" "ConversationStatus" NOT NULL DEFAULT 'AI',
  "turnId" TEXT,
  "busyUntil" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  UNIQUE ("id", "organizationId")
);
CREATE INDEX "Conversation_organizationId_createdById_updatedAt_idx" ON "Conversation"("organizationId", "createdById", "updatedAt");

CREATE TABLE "Message" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "organizationId" TEXT NOT NULL,
  "conversationId" TEXT NOT NULL,
  "position" INTEGER NOT NULL,
  "role" "MessageRole" NOT NULL,
  "content" TEXT NOT NULL,
  "sources" JSONB NOT NULL DEFAULT '[]',
  "tokens" INTEGER,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY ("conversationId", "organizationId") REFERENCES "Conversation"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE,
  UNIQUE ("conversationId", "position")
);
CREATE INDEX "Message_organizationId_idx" ON "Message"("organizationId");

CREATE TABLE "UsageEvent" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "organizationId" TEXT NOT NULL,
  "conversationId" TEXT NOT NULL,
  "type" TEXT NOT NULL DEFAULT 'CHAT',
  "provider" TEXT NOT NULL,
  "model" TEXT NOT NULL,
  "tokensIn" INTEGER,
  "tokensOut" INTEGER,
  "latencyMs" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY ("conversationId", "organizationId") REFERENCES "Conversation"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "UsageEvent_organizationId_createdAt_idx" ON "UsageEvent"("organizationId", "createdAt");
-- Preserve Phase 2's manually managed Chunk_embedding_hnsw_idx.
