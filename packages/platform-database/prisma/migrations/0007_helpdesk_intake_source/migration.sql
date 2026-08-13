ALTER TABLE "HelpdeskTicket" ADD COLUMN "sourceMessageId" UUID;

CREATE UNIQUE INDEX "HelpdeskTicket_organizationId_sourceMessageId_key" ON "HelpdeskTicket"("organizationId", "sourceMessageId");
