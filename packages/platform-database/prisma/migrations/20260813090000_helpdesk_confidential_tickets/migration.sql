-- Restricts a ticket to its requester, its assigned agent, and holders of the
-- helpdesk.confidential permission. Existing tickets stay visible as before.
ALTER TABLE "HelpdeskTicket" ADD COLUMN "isConfidential" BOOLEAN NOT NULL DEFAULT false;

-- Confidential lookups always filter on the organization first.
CREATE INDEX "HelpdeskTicket_organizationId_isConfidential_idx" ON "HelpdeskTicket"("organizationId", "isConfidential");
