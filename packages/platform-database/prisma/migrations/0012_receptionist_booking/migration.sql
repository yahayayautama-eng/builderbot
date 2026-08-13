CREATE TYPE "ReceptionistAppointmentStatus" AS ENUM ('REQUESTED', 'CONFIRMED', 'CANCELLED', 'COMPLETED', 'NO_SHOW');
CREATE TYPE "ReceptionistDepositStatus" AS ENUM ('NOT_REQUIRED', 'PENDING', 'PAID', 'FAILED', 'REFUNDED');
CREATE TYPE "ReceptionistReminderStatus" AS ENUM ('SCHEDULED', 'SENT', 'FAILED', 'CANCELLED');
CREATE TYPE "ReceptionistBookingStep" AS ENUM ('SERVICE', 'DATE', 'SLOT', 'CONFIRM', 'DONE', 'HANDOFF');

CREATE TABLE "ReceptionistService" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT,
    "durationMinutes" INTEGER NOT NULL DEFAULT 30,
    "priceKobo" INTEGER NOT NULL DEFAULT 0,
    "depositRequired" BOOLEAN NOT NULL DEFAULT false,
    "depositAmountKobo" INTEGER,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ReceptionistService_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ReceptionistStaff" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "userId" UUID,
    "displayName" TEXT NOT NULL,
    "email" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ReceptionistStaff_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ReceptionistStaffService" (
    "staffId" UUID NOT NULL,
    "serviceId" UUID NOT NULL,
    CONSTRAINT "ReceptionistStaffService_pkey" PRIMARY KEY ("staffId", "serviceId")
);

CREATE TABLE "ReceptionistStaffSchedule" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "staffId" UUID NOT NULL,
    "dayOfWeek" INTEGER NOT NULL,
    "startMinute" INTEGER NOT NULL,
    "endMinute" INTEGER NOT NULL,
    "timezone" TEXT NOT NULL DEFAULT 'Africa/Lagos',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ReceptionistStaffSchedule_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ReceptionistBookingIntake" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "conversationId" UUID NOT NULL,
    "contactId" UUID NOT NULL,
    "step" "ReceptionistBookingStep" NOT NULL DEFAULT 'SERVICE',
    "serviceId" UUID,
    "requestedDate" TEXT,
    "startAt" TIMESTAMP(3),
    "endAt" TIMESTAMP(3),
    "slotAttempts" JSONB NOT NULL DEFAULT '{}',
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastActivityAt" TIMESTAMP(3) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ReceptionistBookingIntake_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ReceptionistAppointment" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "contactId" UUID NOT NULL,
    "serviceId" UUID NOT NULL,
    "staffId" UUID,
    "branchId" UUID,
    "conversationId" UUID,
    "startAt" TIMESTAMP(3) NOT NULL,
    "endAt" TIMESTAMP(3) NOT NULL,
    "timezone" TEXT NOT NULL DEFAULT 'Africa/Lagos',
    "status" "ReceptionistAppointmentStatus" NOT NULL DEFAULT 'REQUESTED',
    "depositStatus" "ReceptionistDepositStatus" NOT NULL DEFAULT 'NOT_REQUIRED',
    "depositAmountKobo" INTEGER,
    "idempotencyKey" TEXT,
    "notes" TEXT,
    "cancellationReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ReceptionistAppointment_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ReceptionistDeposit" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "appointmentId" UUID NOT NULL,
    "amountKobo" INTEGER NOT NULL,
    "status" "ReceptionistDepositStatus" NOT NULL DEFAULT 'PENDING',
    "provider" TEXT,
    "paymentUrl" TEXT,
    "reference" TEXT,
    "paidAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ReceptionistDeposit_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ReceptionistReminder" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "appointmentId" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "scheduledFor" TIMESTAMP(3) NOT NULL,
    "status" "ReceptionistReminderStatus" NOT NULL DEFAULT 'SCHEDULED',
    "sentAt" TIMESTAMP(3),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ReceptionistReminder_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ReceptionistService_organizationId_slug_key" ON "ReceptionistService"("organizationId", "slug");
CREATE INDEX "ReceptionistService_organizationId_isActive_idx" ON "ReceptionistService"("organizationId", "isActive");
CREATE INDEX "ReceptionistStaff_organizationId_isActive_idx" ON "ReceptionistStaff"("organizationId", "isActive");
CREATE INDEX "ReceptionistStaffService_serviceId_idx" ON "ReceptionistStaffService"("serviceId");
CREATE UNIQUE INDEX "ReceptionistStaffSchedule_staffId_dayOfWeek_startMinute_endMinute_key" ON "ReceptionistStaffSchedule"("staffId", "dayOfWeek", "startMinute", "endMinute");
CREATE INDEX "ReceptionistStaffSchedule_organizationId_dayOfWeek_isActive_idx" ON "ReceptionistStaffSchedule"("organizationId", "dayOfWeek", "isActive");
CREATE UNIQUE INDEX "ReceptionistBookingIntake_conversationId_key" ON "ReceptionistBookingIntake"("conversationId");
CREATE INDEX "ReceptionistBookingIntake_organizationId_step_expiresAt_idx" ON "ReceptionistBookingIntake"("organizationId", "step", "expiresAt");
CREATE INDEX "ReceptionistAppointment_organizationId_startAt_endAt_idx" ON "ReceptionistAppointment"("organizationId", "startAt", "endAt");
CREATE INDEX "ReceptionistAppointment_organizationId_status_idx" ON "ReceptionistAppointment"("organizationId", "status");
CREATE INDEX "ReceptionistAppointment_staffId_startAt_endAt_idx" ON "ReceptionistAppointment"("staffId", "startAt", "endAt");
CREATE UNIQUE INDEX "ReceptionistAppointment_organizationId_idempotencyKey_key" ON "ReceptionistAppointment"("organizationId", "idempotencyKey");
CREATE UNIQUE INDEX "ReceptionistDeposit_appointmentId_key" ON "ReceptionistDeposit"("appointmentId");
CREATE INDEX "ReceptionistDeposit_organizationId_status_idx" ON "ReceptionistDeposit"("organizationId", "status");
CREATE UNIQUE INDEX "ReceptionistReminder_appointmentId_kind_key" ON "ReceptionistReminder"("appointmentId", "kind");
CREATE INDEX "ReceptionistReminder_organizationId_status_scheduledFor_idx" ON "ReceptionistReminder"("organizationId", "status", "scheduledFor");

ALTER TABLE "ReceptionistService" ADD CONSTRAINT "ReceptionistService_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ReceptionistStaff" ADD CONSTRAINT "ReceptionistStaff_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ReceptionistStaff" ADD CONSTRAINT "ReceptionistStaff_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ReceptionistStaffService" ADD CONSTRAINT "ReceptionistStaffService_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "ReceptionistStaff"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ReceptionistStaffService" ADD CONSTRAINT "ReceptionistStaffService_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "ReceptionistService"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ReceptionistStaffSchedule" ADD CONSTRAINT "ReceptionistStaffSchedule_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ReceptionistStaffSchedule" ADD CONSTRAINT "ReceptionistStaffSchedule_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "ReceptionistStaff"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ReceptionistBookingIntake" ADD CONSTRAINT "ReceptionistBookingIntake_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ReceptionistBookingIntake" ADD CONSTRAINT "ReceptionistBookingIntake_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "Conversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ReceptionistBookingIntake" ADD CONSTRAINT "ReceptionistBookingIntake_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ReceptionistBookingIntake" ADD CONSTRAINT "ReceptionistBookingIntake_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "ReceptionistService"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ReceptionistAppointment" ADD CONSTRAINT "ReceptionistAppointment_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ReceptionistAppointment" ADD CONSTRAINT "ReceptionistAppointment_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ReceptionistAppointment" ADD CONSTRAINT "ReceptionistAppointment_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "ReceptionistService"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ReceptionistAppointment" ADD CONSTRAINT "ReceptionistAppointment_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "ReceptionistStaff"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ReceptionistAppointment" ADD CONSTRAINT "ReceptionistAppointment_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ReceptionistAppointment" ADD CONSTRAINT "ReceptionistAppointment_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "Conversation"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ReceptionistDeposit" ADD CONSTRAINT "ReceptionistDeposit_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ReceptionistDeposit" ADD CONSTRAINT "ReceptionistDeposit_appointmentId_fkey" FOREIGN KEY ("appointmentId") REFERENCES "ReceptionistAppointment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ReceptionistReminder" ADD CONSTRAINT "ReceptionistReminder_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ReceptionistReminder" ADD CONSTRAINT "ReceptionistReminder_appointmentId_fkey" FOREIGN KEY ("appointmentId") REFERENCES "ReceptionistAppointment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
