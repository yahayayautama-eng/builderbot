CREATE TYPE "HelpdeskTicketPriority" AS ENUM ('LOW', 'NORMAL', 'HIGH', 'URGENT', 'CRITICAL');
CREATE TYPE "HelpdeskTicketStatus" AS ENUM ('NEW', 'OPEN', 'ASSIGNED', 'IN_PROGRESS', 'WAITING_REQUESTER', 'WAITING_INTERNAL', 'ESCALATED', 'RESOLVED', 'CLOSED', 'CANCELLED');
CREATE TYPE "HelpdeskTicketSource" AS ENUM ('WHATSAPP', 'WEB', 'EMAIL', 'MANUAL', 'API');

CREATE TABLE "HelpdeskDepartment" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "HelpdeskDepartment_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "HelpdeskCategory" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "departmentId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "HelpdeskCategory_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "HelpdeskTicketSequence" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "departmentCode" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "nextValue" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "HelpdeskTicketSequence_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "HelpdeskTicket" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "branchId" UUID,
    "requesterContactId" UUID,
    "requesterUserId" UUID,
    "departmentId" UUID NOT NULL,
    "categoryId" UUID NOT NULL,
    "ticketNumber" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "source" "HelpdeskTicketSource" NOT NULL DEFAULT 'MANUAL',
    "priority" "HelpdeskTicketPriority" NOT NULL DEFAULT 'NORMAL',
    "status" "HelpdeskTicketStatus" NOT NULL DEFAULT 'NEW',
    "assignedAgentId" UUID,
    "escalationLevel" INTEGER NOT NULL DEFAULT 0,
    "firstResponseDueAt" TIMESTAMP(3),
    "resolutionDueAt" TIMESTAMP(3),
    "firstRespondedAt" TIMESTAMP(3),
    "resolvedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "HelpdeskTicket_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "HelpdeskTicketComment" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "ticketId" UUID NOT NULL,
    "authorUserId" UUID,
    "body" TEXT NOT NULL,
    "isInternal" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "HelpdeskTicketComment_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "HelpdeskTicketStatusHistory" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "ticketId" UUID NOT NULL,
    "fromStatus" "HelpdeskTicketStatus",
    "toStatus" "HelpdeskTicketStatus" NOT NULL,
    "actorUserId" UUID,
    "reason" TEXT,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "HelpdeskTicketStatusHistory_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "HelpdeskDepartment_organizationId_code_key" ON "HelpdeskDepartment"("organizationId", "code");
CREATE UNIQUE INDEX "HelpdeskDepartment_organizationId_slug_key" ON "HelpdeskDepartment"("organizationId", "slug");
CREATE INDEX "HelpdeskDepartment_organizationId_isActive_idx" ON "HelpdeskDepartment"("organizationId", "isActive");
CREATE UNIQUE INDEX "HelpdeskCategory_organizationId_slug_key" ON "HelpdeskCategory"("organizationId", "slug");
CREATE UNIQUE INDEX "HelpdeskCategory_departmentId_name_key" ON "HelpdeskCategory"("departmentId", "name");
CREATE INDEX "HelpdeskCategory_organizationId_departmentId_isActive_idx" ON "HelpdeskCategory"("organizationId", "departmentId", "isActive");
CREATE UNIQUE INDEX "HelpdeskTicketSequence_organizationId_departmentCode_year_key" ON "HelpdeskTicketSequence"("organizationId", "departmentCode", "year");
CREATE INDEX "HelpdeskTicketSequence_organizationId_idx" ON "HelpdeskTicketSequence"("organizationId");
CREATE UNIQUE INDEX "HelpdeskTicket_organizationId_ticketNumber_key" ON "HelpdeskTicket"("organizationId", "ticketNumber");
CREATE INDEX "HelpdeskTicket_organizationId_status_priority_idx" ON "HelpdeskTicket"("organizationId", "status", "priority");
CREATE INDEX "HelpdeskTicket_organizationId_assignedAgentId_idx" ON "HelpdeskTicket"("organizationId", "assignedAgentId");
CREATE INDEX "HelpdeskTicket_requesterContactId_idx" ON "HelpdeskTicket"("requesterContactId");
CREATE INDEX "HelpdeskTicketComment_organizationId_ticketId_createdAt_idx" ON "HelpdeskTicketComment"("organizationId", "ticketId", "createdAt");
CREATE INDEX "HelpdeskTicketStatusHistory_organizationId_ticketId_createdAt_idx" ON "HelpdeskTicketStatusHistory"("organizationId", "ticketId", "createdAt");

ALTER TABLE "HelpdeskDepartment" ADD CONSTRAINT "HelpdeskDepartment_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "HelpdeskCategory" ADD CONSTRAINT "HelpdeskCategory_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "HelpdeskCategory" ADD CONSTRAINT "HelpdeskCategory_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "HelpdeskDepartment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "HelpdeskTicketSequence" ADD CONSTRAINT "HelpdeskTicketSequence_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "HelpdeskTicketSequence" ADD CONSTRAINT "HelpdeskTicketSequence_department_fkey" FOREIGN KEY ("organizationId", "departmentCode") REFERENCES "HelpdeskDepartment"("organizationId", "code") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "HelpdeskTicket" ADD CONSTRAINT "HelpdeskTicket_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "HelpdeskTicket" ADD CONSTRAINT "HelpdeskTicket_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "HelpdeskTicket" ADD CONSTRAINT "HelpdeskTicket_requesterContactId_fkey" FOREIGN KEY ("requesterContactId") REFERENCES "Contact"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "HelpdeskTicket" ADD CONSTRAINT "HelpdeskTicket_requesterUserId_fkey" FOREIGN KEY ("requesterUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "HelpdeskTicket" ADD CONSTRAINT "HelpdeskTicket_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "HelpdeskDepartment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "HelpdeskTicket" ADD CONSTRAINT "HelpdeskTicket_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "HelpdeskCategory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "HelpdeskTicket" ADD CONSTRAINT "HelpdeskTicket_assignedAgentId_fkey" FOREIGN KEY ("assignedAgentId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "HelpdeskTicketComment" ADD CONSTRAINT "HelpdeskTicketComment_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "HelpdeskTicketComment" ADD CONSTRAINT "HelpdeskTicketComment_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "HelpdeskTicket"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "HelpdeskTicketComment" ADD CONSTRAINT "HelpdeskTicketComment_authorUserId_fkey" FOREIGN KEY ("authorUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "HelpdeskTicketStatusHistory" ADD CONSTRAINT "HelpdeskTicketStatusHistory_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "HelpdeskTicketStatusHistory" ADD CONSTRAINT "HelpdeskTicketStatusHistory_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "HelpdeskTicket"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "HelpdeskTicketStatusHistory" ADD CONSTRAINT "HelpdeskTicketStatusHistory_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
