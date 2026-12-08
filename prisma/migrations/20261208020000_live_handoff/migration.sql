CREATE TYPE "AgentStatus" AS ENUM ('ONLINE', 'OFFLINE');
ALTER TABLE "Conversation" ADD COLUMN "assignedAgentId" TEXT, ADD COLUMN "handoffAt" TIMESTAMP(3), ADD COLUMN "handoffReason" TEXT, ADD COLUMN "failedAnswers" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Conversation" ADD CONSTRAINT "Conversation_assignedAgentId_organizationId_fkey" FOREIGN KEY ("assignedAgentId", "organizationId") REFERENCES "Membership"("id", "organizationId") ON DELETE SET NULL ("assignedAgentId") ON UPDATE CASCADE;
CREATE INDEX "Conversation_organizationId_status_assignedAgentId_idx" ON "Conversation"("organizationId", "status", "assignedAgentId");
ALTER TABLE "Message" ADD COLUMN "clientMessageId" TEXT, ADD COLUMN "senderMembershipId" TEXT;
CREATE UNIQUE INDEX "Message_conversationId_clientMessageId_key" ON "Message"("conversationId", "clientMessageId");
CREATE TABLE "AgentProfile" (
  "membershipId" TEXT NOT NULL PRIMARY KEY, "organizationId" TEXT NOT NULL,
  "status" "AgentStatus" NOT NULL DEFAULT 'OFFLINE', "maxConcurrent" INTEGER NOT NULL DEFAULT 3,
  "lastAssignedAt" TIMESTAMP(3),
  CONSTRAINT "AgentProfile_capacity_check" CHECK ("maxConcurrent" BETWEEN 1 AND 20),
  FOREIGN KEY ("membershipId", "organizationId") REFERENCES "Membership"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "AgentProfile_organizationId_idx" ON "AgentProfile"("organizationId");
CREATE UNIQUE INDEX "AgentProfile_membershipId_organizationId_key" ON "AgentProfile"("membershipId", "organizationId");
CREATE TABLE "AgentConnection" (
  "id" TEXT NOT NULL PRIMARY KEY, "organizationId" TEXT NOT NULL, "membershipId" TEXT NOT NULL,
  "processId" TEXT NOT NULL, "expiresAt" TIMESTAMP(3) NOT NULL,
  FOREIGN KEY ("membershipId", "organizationId") REFERENCES "Membership"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "AgentConnection_organizationId_membershipId_expiresAt_idx" ON "AgentConnection"("organizationId", "membershipId", "expiresAt");
CREATE INDEX "AgentConnection_expiresAt_idx" ON "AgentConnection"("expiresAt");
CREATE TABLE "RealtimeEvent" (
  "id" BIGSERIAL PRIMARY KEY, "organizationId" TEXT NOT NULL, "conversationId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "publishedAt" TIMESTAMP(3),
  FOREIGN KEY ("conversationId", "organizationId") REFERENCES "Conversation"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "RealtimeEvent_publishedAt_id_idx" ON "RealtimeEvent"("publishedAt", "id");
CREATE INDEX "RealtimeEvent_organizationId_idx" ON "RealtimeEvent"("organizationId");
CREATE TABLE "Ticket" (
  "id" TEXT NOT NULL PRIMARY KEY, "organizationId" TEXT NOT NULL, "conversationId" TEXT NOT NULL,
  "subject" TEXT NOT NULL, "status" TEXT NOT NULL DEFAULT 'OPEN', "priority" TEXT NOT NULL DEFAULT 'NORMAL',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY ("conversationId", "organizationId") REFERENCES "Conversation"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "Ticket_conversationId_key" ON "Ticket"("conversationId");
CREATE INDEX "Ticket_organizationId_status_idx" ON "Ticket"("organizationId", "status");
CREATE UNIQUE INDEX "Ticket_conversationId_organizationId_key" ON "Ticket"("conversationId", "organizationId");
