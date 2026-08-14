import { Prisma, type PrismaClient } from '@platform/database'

const LAGOS_OFFSET = '+01:00'
const ACTIVE_APPOINTMENT_STATUSES = ['REQUESTED', 'CONFIRMED'] as const

export class BookingConflictError extends Error {
    public readonly statusCode = 409

    public constructor(message = 'The selected appointment slot is no longer available') {
        super(message)
        this.name = 'BookingConflictError'
    }
}

export type AvailabilitySlot = { startAt: Date; endAt: Date; staffId: string; staffName: string }

export type PaystackDeposit = { authorizationUrl: string; accessCode: string; reference: string }

export type AppointmentInput = {
    organizationId: string
    contactId: string
    serviceId: string
    startAt: Date
    staffId?: string
    branchId?: string
    conversationId?: string
    idempotencyKey?: string
    notes?: string
}

export async function listAvailability(database: PrismaClient, input: { organizationId: string; serviceId: string; date: string; staffId?: string }): Promise<AvailabilitySlot[]> {
    const date = assertDateKey(input.date)
    const service = await database.receptionistService.findFirst({ where: { id: input.serviceId, organizationId: input.organizationId, isActive: true }, select: { durationMinutes: true } })
    if (!service) throw new Error('The selected receptionist service is invalid')
    const dayOfWeek = new Date(`${date}T12:00:00${LAGOS_OFFSET}`).getUTCDay()
    const dayStart = localDateTime(date, 0)
    const dayEnd = localDateTime(addDateKey(date, 1), 0)
    const staff = await database.receptionistStaff.findMany({
        where: { organizationId: input.organizationId, isActive: true, ...(input.staffId ? { id: input.staffId } : {}), services: { some: { serviceId: input.serviceId } } },
        include: { schedules: { where: { organizationId: input.organizationId, dayOfWeek, isActive: true } } },
        orderBy: { displayName: 'asc' },
    })
    const appointments = await database.receptionistAppointment.findMany({ where: { organizationId: input.organizationId, startAt: { lt: dayEnd }, endAt: { gt: dayStart }, status: { in: [...ACTIVE_APPOINTMENT_STATUSES] } }, select: { staffId: true, startAt: true, endAt: true } })
    const result: AvailabilitySlot[] = []
    for (const member of staff) for (const schedule of member.schedules) {
        for (let minute = schedule.startMinute; minute + service.durationMinutes <= schedule.endMinute; minute += 30) {
            const startAt = localDateTime(date, minute)
            const endAt = new Date(startAt.getTime() + service.durationMinutes * 60_000)
            if (!appointments.some((appointment) => appointment.staffId === member.id && appointment.startAt < endAt && appointment.endAt > startAt)) result.push({ startAt, endAt, staffId: member.id, staffName: member.displayName })
        }
    }
    return result
}

export async function createAppointment(database: PrismaClient, input: AppointmentInput) {
    if (input.idempotencyKey) {
        const existing = await database.receptionistAppointment.findFirst({ where: { organizationId: input.organizationId, idempotencyKey: input.idempotencyKey }, include: appointmentInclude })
        if (existing) return existing
    }
    const service = await database.receptionistService.findFirst({ where: { id: input.serviceId, organizationId: input.organizationId, isActive: true }, select: { id: true, durationMinutes: true, depositRequired: true, depositAmountKobo: true, priceKobo: true } })
    const contact = await database.contact.findFirst({ where: { id: input.contactId, organizationId: input.organizationId }, select: { id: true } })
    if (!service || !contact) throw new Error('The selected service or contact is invalid')
    const date = localDateKey(input.startAt)
    const slots = await listAvailability(database, { organizationId: input.organizationId, serviceId: input.serviceId, date, staffId: input.staffId })
    const slot = slots.find((candidate) => candidate.startAt.getTime() === input.startAt.getTime())
    if (!slot) throw new BookingConflictError()
    return database.$transaction(async (transaction) => {
        if (input.idempotencyKey) {
            const existing = await transaction.receptionistAppointment.findFirst({ where: { organizationId: input.organizationId, idempotencyKey: input.idempotencyKey }, include: appointmentInclude })
            if (existing) return existing
        }
        const conflict = await transaction.receptionistAppointment.findFirst({ where: { organizationId: input.organizationId, staffId: slot.staffId, startAt: { lt: slot.endAt }, endAt: { gt: slot.startAt }, status: { in: [...ACTIVE_APPOINTMENT_STATUSES] } }, select: { id: true } })
        if (conflict) throw new BookingConflictError()
        const appointment = await transaction.receptionistAppointment.create({
            data: {
                organizationId: input.organizationId,
                contactId: input.contactId,
                serviceId: input.serviceId,
                staffId: slot.staffId,
                branchId: input.branchId,
                conversationId: input.conversationId,
                startAt: slot.startAt,
                endAt: slot.endAt,
                status: service.depositRequired ? 'REQUESTED' : 'CONFIRMED',
                depositStatus: service.depositRequired ? 'PENDING' : 'NOT_REQUIRED',
                depositAmountKobo: service.depositRequired ? service.depositAmountKobo ?? service.priceKobo : null,
                idempotencyKey: input.idempotencyKey,
                notes: input.notes,
                ...(service.depositRequired ? { deposit: { create: { organizationId: input.organizationId, amountKobo: service.depositAmountKobo ?? service.priceKobo, status: 'PENDING' } } } : {}),
                reminders: { create: [{ organizationId: input.organizationId, kind: '24H', scheduledFor: new Date(slot.startAt.getTime() - 24 * 60 * 60_000) }, { organizationId: input.organizationId, kind: '1H', scheduledFor: new Date(slot.startAt.getTime() - 60 * 60_000) }] },
            },
            include: appointmentInclude,
        })
        await transaction.auditLog.create({ data: { organizationId: input.organizationId, action: 'appointment.created', entityType: 'ReceptionistAppointment', entityId: appointment.id, metadata: { serviceId: input.serviceId, startAt: appointment.startAt.toISOString() } } })
        return appointment
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable })
}

export async function cancelAppointment(database: PrismaClient, organizationId: string, appointmentId: string, reason?: string) {
    const appointment = await database.receptionistAppointment.findFirst({ where: { id: appointmentId, organizationId, status: { in: [...ACTIVE_APPOINTMENT_STATUSES] } }, select: { id: true } })
    if (!appointment) throw new Error('Appointment not found or already closed')
    return database.$transaction(async (transaction) => {
        const updated = await transaction.receptionistAppointment.update({ where: { id: appointment.id }, data: { status: 'CANCELLED', depositStatus: 'REFUNDED', cancellationReason: reason }, include: appointmentInclude })
        await transaction.receptionistReminder.updateMany({ where: { appointmentId: appointment.id, status: 'SCHEDULED' }, data: { status: 'CANCELLED' } })
        await transaction.auditLog.create({ data: { organizationId, action: 'appointment.cancelled', entityType: 'ReceptionistAppointment', entityId: appointment.id, metadata: { reason: reason ?? null } } })
        return updated
    })
}

export async function listAppointmentDashboard(database: PrismaClient, organizationId: string, from: Date, to: Date) {
    return database.receptionistAppointment.findMany({ where: { organizationId, startAt: { lt: to }, endAt: { gt: from } }, include: appointmentInclude, orderBy: { startAt: 'asc' } })
}

export async function initializePaystackDeposit(input: { secretKey: string; baseUrl: string; amountKobo: number; email: string; reference: string; metadata: Record<string, string>; callbackUrl?: string }): Promise<PaystackDeposit> {
    const response = await fetch(`${input.baseUrl.replace(/\/$/, '')}/transaction/initialize`, {
        method: 'POST',
        headers: { authorization: `Bearer ${input.secretKey}`, 'content-type': 'application/json' },
        body: JSON.stringify({ amount: String(input.amountKobo), email: input.email, currency: 'NGN', reference: input.reference, metadata: JSON.stringify(input.metadata), ...(input.callbackUrl ? { callback_url: input.callbackUrl } : {}) }),
    })
    const body = await response.json().catch(() => ({})) as { status?: boolean; message?: string; data?: { authorization_url?: string; access_code?: string; reference?: string } }
    if (!response.ok || !body.status || !body.data?.authorization_url || !body.data.access_code || !body.data.reference) throw new Error(body.message || `Paystack deposit initialization failed with status ${response.status}`)
    return { authorizationUrl: body.data.authorization_url, accessCode: body.data.access_code, reference: body.data.reference }
}

export async function verifyPaystackDeposit(input: { secretKey: string; baseUrl: string; reference: string }): Promise<{ status: string; reference: string; amountKobo: number }> {
    const response = await fetch(`${input.baseUrl.replace(/\/$/, '')}/transaction/verify/${encodeURIComponent(input.reference)}`, { headers: { authorization: `Bearer ${input.secretKey}` } })
    const body = await response.json().catch(() => ({})) as { status?: boolean; message?: string; data?: { status?: string; reference?: string; amount?: number } }
    if (!response.ok || !body.status || !body.data?.status || !body.data.reference || typeof body.data.amount !== 'number') throw new Error(body.message || `Paystack deposit verification failed with status ${response.status}`)
    return { status: body.data.status, reference: body.data.reference, amountKobo: body.data.amount }
}

const appointmentInclude = { service: { select: { name: true, durationMinutes: true, priceKobo: true } }, staff: { select: { displayName: true } }, contact: { select: { id: true, name: true, externalId: true, phone: true } }, deposit: true } as const

function assertDateKey(value: string): string {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(`${value}T00:00:00${LAGOS_OFFSET}`))) throw new Error('A valid date in YYYY-MM-DD format is required')
    return value
}

function addDateKey(value: string, days: number): string {
    const date = new Date(`${value}T12:00:00${LAGOS_OFFSET}`)
    date.setUTCDate(date.getUTCDate() + days)
    return date.toISOString().slice(0, 10)
}

function localDateTime(date: string, minute: number): Date {
    return new Date(`${date}T${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}:00${LAGOS_OFFSET}`)
}

function localDateKey(value: Date): string {
    return new Date(value.getTime() + 60 * 60_000).toISOString().slice(0, 10)
}
