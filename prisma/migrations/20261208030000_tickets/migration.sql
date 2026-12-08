CREATE TYPE "TicketStatus" AS ENUM ('OPEN', 'PENDING', 'RESOLVED', 'CLOSED');
CREATE TYPE "TicketPriority" AS ENUM ('LOW', 'NORMAL', 'HIGH', 'URGENT');
CREATE TYPE "TicketOrigin" AS ENUM ('MANUAL', 'OFFLINE', 'CONTACT');
CREATE TYPE "TicketEventType" AS ENUM ('CREATED', 'IMPORTED', 'SUBJECT_CHANGED', 'STATUS_CHANGED', 'PRIORITY_CHANGED', 'ASSIGNEE_CHANGED', 'NOTE_ADDED', 'CONTACT_RECEIVED');
ALTER TABLE "Ticket" ALTER COLUMN "status" DROP DEFAULT, ALTER COLUMN "priority" DROP DEFAULT;
ALTER TABLE "Ticket" ALTER COLUMN "status" TYPE "TicketStatus" USING "status"::"TicketStatus", ALTER COLUMN "priority" TYPE "TicketPriority" USING "priority"::"TicketPriority";
ALTER TABLE "Ticket" ALTER COLUMN "status" SET DEFAULT 'OPEN', ALTER COLUMN "priority" SET DEFAULT 'NORMAL', ALTER COLUMN "conversationId" DROP NOT NULL;
ALTER TABLE "Ticket" ADD COLUMN "assigneeId" TEXT, ADD COLUMN "origin" "TicketOrigin" NOT NULL DEFAULT 'MANUAL', ADD COLUMN "managedByHandoff" BOOLEAN NOT NULL DEFAULT false, ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1, ADD COLUMN "requestId" TEXT, ADD COLUMN "requestHash" TEXT;
UPDATE "Ticket" SET "origin" = 'OFFLINE', "managedByHandoff" = true;
UPDATE "Ticket" t SET "assigneeId" = c."assignedAgentId" FROM "Conversation" c WHERE c."id" = t."conversationId" AND c."organizationId" = t."organizationId";
CREATE UNIQUE INDEX "Ticket_id_organizationId_key" ON "Ticket"("id", "organizationId");
CREATE UNIQUE INDEX "Ticket_organizationId_requestId_key" ON "Ticket"("organizationId", "requestId");
CREATE INDEX "Ticket_organizationId_updatedAt_id_idx" ON "Ticket"("organizationId", "updatedAt", "id");
CREATE INDEX "Ticket_organizationId_assigneeId_idx" ON "Ticket"("organizationId", "assigneeId");
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_assigneeId_organizationId_fkey" FOREIGN KEY ("assigneeId", "organizationId") REFERENCES "Membership"("id", "organizationId") ON DELETE SET NULL ("assigneeId") ON UPDATE CASCADE;
CREATE TABLE "TicketEvent" (
  "id" TEXT NOT NULL PRIMARY KEY, "organizationId" TEXT NOT NULL, "ticketId" TEXT NOT NULL,
  "type" "TicketEventType" NOT NULL, "actorId" TEXT, "actorName" TEXT NOT NULL, "body" TEXT, "payload" JSONB NOT NULL DEFAULT '{}',
  "requestId" TEXT, "requestHash" TEXT, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TicketEvent_ticketId_organizationId_fkey" FOREIGN KEY ("ticketId", "organizationId") REFERENCES "Ticket"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "TicketEvent_actorId_organizationId_fkey" FOREIGN KEY ("actorId", "organizationId") REFERENCES "Membership"("id", "organizationId") ON DELETE SET NULL ("actorId") ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "TicketEvent_organizationId_requestId_key" ON "TicketEvent"("organizationId", "requestId");
CREATE INDEX "TicketEvent_organizationId_ticketId_createdAt_id_idx" ON "TicketEvent"("organizationId", "ticketId", "createdAt", "id");
INSERT INTO "TicketEvent" ("id", "organizationId", "ticketId", "type", "actorName", "body", "payload")
SELECT gen_random_uuid()::text, "organizationId", "id", 'IMPORTED', 'System', 'Existing ticket imported; earlier field changes were not audited.', jsonb_build_object('status', "status", 'priority', "priority", 'assigneeId', "assigneeId") FROM "Ticket";

-- Column-specific SET NULL behavior and audit preservation are managed in SQL.
CREATE FUNCTION "audit_ticket_member_removal"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE row_ticket RECORD;
BEGIN
  FOR row_ticket IN SELECT "id" FROM "Ticket" WHERE "organizationId" = OLD."organizationId" AND "assigneeId" = OLD."id" FOR UPDATE LOOP
    UPDATE "Ticket" SET "assigneeId" = NULL, "version" = "version" + 1, "updatedAt" = NOW(), "managedByHandoff" = false WHERE "id" = row_ticket."id" AND "organizationId" = OLD."organizationId";
    INSERT INTO "TicketEvent" ("id", "organizationId", "ticketId", "type", "actorName", "payload") VALUES (gen_random_uuid()::text, OLD."organizationId", row_ticket."id", 'ASSIGNEE_CHANGED', 'System', jsonb_build_object('from', OLD."id", 'to', NULL, 'reason', 'membership_removed'));
  END LOOP;
  RETURN OLD;
END $$;
CREATE TRIGGER "ticket_member_removal" BEFORE DELETE ON "Membership" FOR EACH ROW EXECUTE FUNCTION "audit_ticket_member_removal"();
