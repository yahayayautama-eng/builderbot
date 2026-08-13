CREATE TABLE "HelpdeskSlaPolicy" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "priority" "HelpdeskTicketPriority" NOT NULL,
    "firstResponseMinutes" INTEGER NOT NULL,
    "resolutionMinutes" INTEGER NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "HelpdeskSlaPolicy_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "HelpdeskTicket" ADD COLUMN "slaPolicyId" UUID;

CREATE UNIQUE INDEX "HelpdeskSlaPolicy_organizationId_priority_key" ON "HelpdeskSlaPolicy"("organizationId", "priority");
CREATE INDEX "HelpdeskSlaPolicy_organizationId_isActive_idx" ON "HelpdeskSlaPolicy"("organizationId", "isActive");
CREATE INDEX "HelpdeskTicket_organizationId_slaPolicyId_idx" ON "HelpdeskTicket"("organizationId", "slaPolicyId");

ALTER TABLE "HelpdeskSlaPolicy" ADD CONSTRAINT "HelpdeskSlaPolicy_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "HelpdeskTicket" ADD CONSTRAINT "HelpdeskTicket_slaPolicyId_fkey" FOREIGN KEY ("slaPolicyId") REFERENCES "HelpdeskSlaPolicy"("id") ON DELETE SET NULL ON UPDATE CASCADE;
