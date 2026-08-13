ALTER TABLE "User" ADD COLUMN "isSuperAdmin" BOOLEAN NOT NULL DEFAULT false;

CREATE TYPE "TicketIntakeStep" AS ENUM ('DEPARTMENT', 'CATEGORY', 'DESCRIPTION', 'CONFIRM', 'DONE', 'HANDOFF');

CREATE TABLE "TicketIntake" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "conversationId" UUID NOT NULL,
    "step" "TicketIntakeStep" NOT NULL DEFAULT 'DEPARTMENT',
    "departmentId" UUID,
    "categoryId" UUID,
    "description" TEXT,
    "slotAttempts" JSONB NOT NULL DEFAULT '{}',
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastActivityAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "TicketIntake_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "TicketIntake_conversationId_key" ON "TicketIntake"("conversationId");
CREATE INDEX "TicketIntake_organizationId_step_expiresAt_idx" ON "TicketIntake"("organizationId", "step", "expiresAt");

ALTER TABLE "TicketIntake" ADD CONSTRAINT "TicketIntake_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TicketIntake" ADD CONSTRAINT "TicketIntake_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "Conversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TicketIntake" ADD CONSTRAINT "TicketIntake_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "HelpdeskDepartment"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "TicketIntake" ADD CONSTRAINT "TicketIntake_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "HelpdeskCategory"("id") ON DELETE SET NULL ON UPDATE CASCADE;
