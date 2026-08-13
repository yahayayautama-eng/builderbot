ALTER TABLE "Organization" ADD COLUMN "aiMonthlyCapNgn" DOUBLE PRECISION NOT NULL DEFAULT 10000;
ALTER TABLE "Organization" ADD COLUMN "aiRedactionRelaxed" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Contact" ADD COLUMN "verifiedUserId" UUID;
ALTER TABLE "Contact" ADD COLUMN "verifiedAt" TIMESTAMP(3);
ALTER TABLE "Contact" ADD COLUMN "verificationMethod" TEXT;
ALTER TABLE "HelpdeskTicket" ADD COLUMN "requesterVerified" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "StaffDirectoryEntry" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "userId" UUID,
    "identifier" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "StaffDirectoryEntry_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ContactVerificationChallenge" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "contactId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "otpHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "consumedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ContactVerificationChallenge_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AiUsage" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "conversationId" UUID,
    "provider" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "inputTokens" INTEGER,
    "outputTokens" INTEGER,
    "latencyMs" INTEGER NOT NULL,
    "costNgn" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "outcome" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AiUsage_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "StaffDirectoryEntry_organizationId_identifier_key" ON "StaffDirectoryEntry"("organizationId", "identifier");
CREATE INDEX "StaffDirectoryEntry_organizationId_email_idx" ON "StaffDirectoryEntry"("organizationId", "email");
CREATE INDEX "ContactVerificationChallenge_organizationId_contactId_createdAt_idx" ON "ContactVerificationChallenge"("organizationId", "contactId", "createdAt");
CREATE INDEX "ContactVerificationChallenge_expiresAt_consumedAt_idx" ON "ContactVerificationChallenge"("expiresAt", "consumedAt");
CREATE INDEX "AiUsage_organizationId_createdAt_idx" ON "AiUsage"("organizationId", "createdAt");
CREATE INDEX "AiUsage_organizationId_conversationId_createdAt_idx" ON "AiUsage"("organizationId", "conversationId", "createdAt");
CREATE INDEX "Contact_verifiedUserId_idx" ON "Contact"("verifiedUserId");

ALTER TABLE "Contact" ADD CONSTRAINT "Contact_verifiedUserId_fkey" FOREIGN KEY ("verifiedUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "StaffDirectoryEntry" ADD CONSTRAINT "StaffDirectoryEntry_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StaffDirectoryEntry" ADD CONSTRAINT "StaffDirectoryEntry_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ContactVerificationChallenge" ADD CONSTRAINT "ContactVerificationChallenge_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ContactVerificationChallenge" ADD CONSTRAINT "ContactVerificationChallenge_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ContactVerificationChallenge" ADD CONSTRAINT "ContactVerificationChallenge_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AiUsage" ADD CONSTRAINT "AiUsage_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AiUsage" ADD CONSTRAINT "AiUsage_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "Conversation"("id") ON DELETE SET NULL ON UPDATE CASCADE;
