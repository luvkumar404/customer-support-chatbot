CREATE TABLE "Customer" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "organizationId" TEXT NOT NULL,
  "origin" TEXT NOT NULL,
  "name" TEXT,
  "email" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Customer_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "Customer_id_organizationId_key" ON "Customer"("id", "organizationId");
CREATE INDEX "Customer_organizationId_idx" ON "Customer"("organizationId");
ALTER TABLE "Conversation" ALTER COLUMN "createdById" DROP NOT NULL;
ALTER TABLE "Conversation" ADD COLUMN "customerId" TEXT;
ALTER TABLE "Conversation" ADD CONSTRAINT "Conversation_customerId_organizationId_fkey" FOREIGN KEY ("customerId", "organizationId") REFERENCES "Customer"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Conversation" ADD CONSTRAINT "Conversation_identity_check" CHECK (("createdById" IS NULL) <> ("customerId" IS NULL));
CREATE INDEX "Conversation_organizationId_customerId_updatedAt_idx" ON "Conversation"("organizationId", "customerId", "updatedAt");
