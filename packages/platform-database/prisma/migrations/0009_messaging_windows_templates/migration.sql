CREATE TYPE "MessageTemplateCategory" AS ENUM ('UTILITY', 'AUTHENTICATION', 'MARKETING');
CREATE TYPE "MessageTemplateStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED', 'PAUSED');

ALTER TABLE "Conversation" ADD COLUMN "lastInboundAt" TIMESTAMP(3);

CREATE TABLE "MessageTemplate" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "contentSid" TEXT NOT NULL,
    "friendlyName" TEXT NOT NULL,
    "language" TEXT NOT NULL,
    "category" "MessageTemplateCategory" NOT NULL,
    "bodyVariables" JSONB NOT NULL DEFAULT '[]',
    "status" "MessageTemplateStatus" NOT NULL DEFAULT 'DRAFT',
    "rejectionReason" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "MessageTemplate_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "MessageTemplate_organizationId_friendlyName_language_version_key" ON "MessageTemplate"("organizationId", "friendlyName", "language", "version");
CREATE INDEX "MessageTemplate_organizationId_status_idx" ON "MessageTemplate"("organizationId", "status");

ALTER TABLE "MessageTemplate" ADD CONSTRAINT "MessageTemplate_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
