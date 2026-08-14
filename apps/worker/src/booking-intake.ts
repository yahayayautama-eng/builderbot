import type { PrismaClient } from '@platform/database'
import { BookingConflictError, createAppointment, listAvailability, type AvailabilitySlot } from '@platform/receptionist'

type BookingStep = 'SERVICE' | 'DATE' | 'SLOT' | 'CONFIRM' | 'DONE' | 'HANDOFF'

export type BookingIntakeInput = {
    organizationId: string
    conversationId: string
    contactId: string
    messageId: string
    text: string
}

export type BookingIntakeReply = { text: string; handoff: boolean }

type BookingState = {
    step: BookingStep
    serviceId?: string
    serviceName?: string
    requestedDate?: string
    startAt?: Date
    endAt?: Date
    staffId?: string
}

export async function runBookingIntake(database: PrismaClient, input: BookingIntakeInput): Promise<BookingIntakeReply> {
    const duplicate = await database.receptionistAppointment.findFirst({ where: { organizationId: input.organizationId, idempotencyKey: `whatsapp:${input.messageId}` }, include: { service: { select: { name: true } }, staff: { select: { displayName: true } } } })
    if (duplicate) return { text: `Your ${duplicate.service.name} appointment is already booked for ${formatDate(duplicate.startAt)} with ${duplicate.staff?.displayName ?? 'our team'}.`, handoff: false }
    let intake = await database.receptionistBookingIntake.findUnique({ where: { conversationId: input.conversationId } })
    if (intake && intake.expiresAt <= new Date()) {
        await database.receptionistBookingIntake.delete({ where: { id: intake.id } })
        intake = null
    }
    const services = await database.receptionistService.findMany({ where: { organizationId: input.organizationId, isActive: true }, orderBy: { name: 'asc' }, select: { id: true, name: true, slug: true } })
    if (services.length === 0) return handoff(database, input, 'There are no bookable services configured yet. I am handing this conversation to the team.')
    const state: BookingState = intake ? { step: intake.step, serviceId: intake.serviceId ?? undefined, serviceName: services.find((service) => service.id === intake.serviceId)?.name, requestedDate: intake.requestedDate ?? undefined, startAt: intake.startAt ?? undefined, endAt: intake.endAt ?? undefined } : { step: 'SERVICE' }
    const text = input.text.trim()
    const attempts = recordAttempt(intake?.slotAttempts, state.step)

    if (state.step === 'SERVICE') {
        const service = matchService(text, services)
        if (!service) return persist(database, input, state, attempts, `Which service would you like to book? ${services.map((item) => item.name).join(', ')}.`)
        state.serviceId = service.id
        state.serviceName = service.name
        state.step = 'DATE'
        return persist(database, input, state, attempts, `Great — ${service.name}. What date would you prefer? You can say “tomorrow” or use YYYY-MM-DD.`)
    }

    if (state.step === 'DATE') {
        const requestedDate = parseDate(text)
        if (!requestedDate) return persist(database, input, state, attempts, 'What date should I check? Please say “tomorrow” or use YYYY-MM-DD.')
        state.requestedDate = requestedDate
        state.step = 'SLOT'
        return showSlots(database, input, state, attempts)
    }

    if (state.step === 'SLOT') {
        const slotNumber = /^\s*[1-9]\d*\s*$/.test(text) ? Number(text) : undefined
        const requestedMinutes = slotNumber === undefined ? parseTime(text) : undefined
        const slots = await getSlots(database, input.organizationId, state.serviceId!, state.requestedDate!)
        const selected = slotNumber !== undefined ? slots[slotNumber - 1] : slots.find((slot) => localMinutes(slot.startAt) === requestedMinutes)
        if (!selected) {
            if ((attempts[state.step] ?? 0) >= 2) return handoff(database, input, 'I could not match that time to an available slot. I am handing this to the team to arrange it.')
            return persist(database, input, state, attempts, slots.length ? `That time is not available. Choose one of these: ${formatSlots(slots)}.` : 'There are no available slots on that date. Please choose another date.')
        }
        state.startAt = selected.startAt
        state.endAt = selected.endAt
        state.staffId = selected.staffId
        state.step = 'CONFIRM'
        return persist(database, input, state, attempts, `I found ${formatSlot(selected)} with ${selected.staffName}. Should I book it? Reply YES or NO.`)
    }

    if (state.step === 'CONFIRM') {
        if (/^(no|n|change|correct|wrong)\b/i.test(text)) {
            state.step = 'SLOT'
            return persist(database, input, state, attempts, 'No problem. Tell me another time, or reply with a slot number from the available options.')
        }
        if (!/^(yes|y|confirm|book|okay|ok)\b/i.test(text)) return persist(database, input, state, attempts, 'Please reply YES to book this slot or NO to choose another time.')
        try {
            const appointment = await createAppointment(database, { organizationId: input.organizationId, contactId: input.contactId, serviceId: state.serviceId!, startAt: state.startAt!, staffId: state.staffId, conversationId: input.conversationId, idempotencyKey: `whatsapp:${input.messageId}` })
            await database.receptionistBookingIntake.deleteMany({ where: { conversationId: input.conversationId } })
            const deposit = appointment.depositStatus === 'PENDING' ? ` A deposit of ₦${((appointment.depositAmountKobo ?? 0) / 100).toLocaleString('en-NG')} is pending.` : ''
            return { text: `Booked: ${appointment.service.name} on ${formatDate(appointment.startAt)} with ${appointment.staff?.displayName ?? 'our team'}.${deposit}`, handoff: false }
        } catch (error) {
            if (error instanceof BookingConflictError) {
                state.step = 'SLOT'
                return persist(database, input, state, attempts, 'That slot was just taken. I will show the remaining times for the date.')
            }
            throw error
        }
    }

    return { text: 'A team member is already handling this booking.', handoff: true }
}

async function showSlots(database: PrismaClient, input: BookingIntakeInput, state: BookingState, attempts: Record<string, number>): Promise<BookingIntakeReply> {
    const slots = await getSlots(database, input.organizationId, state.serviceId!, state.requestedDate!)
    if (!slots.length) return persist(database, input, state, attempts, 'There are no available slots on that date. What other date should I check?')
    state.step = 'SLOT'
    return persist(database, input, state, attempts, `Available times for ${state.requestedDate}: ${formatSlots(slots)}. Reply with a time or slot number.`)
}

async function getSlots(database: PrismaClient, organizationId: string, serviceId: string, date: string): Promise<AvailabilitySlot[]> {
    return listAvailability(database, { organizationId, serviceId, date })
}

async function persist(database: PrismaClient, input: BookingIntakeInput, state: BookingState, attempts: Record<string, number>, text: string): Promise<BookingIntakeReply> {
    await database.receptionistBookingIntake.upsert({
        where: { conversationId: input.conversationId },
        update: { step: state.step, serviceId: state.serviceId, requestedDate: state.requestedDate, startAt: state.startAt, endAt: state.endAt, slotAttempts: attempts, expiresAt: new Date(Date.now() + 30 * 60_000) },
        create: { organizationId: input.organizationId, conversationId: input.conversationId, contactId: input.contactId, step: state.step, serviceId: state.serviceId, requestedDate: state.requestedDate, startAt: state.startAt, endAt: state.endAt, slotAttempts: attempts, expiresAt: new Date(Date.now() + 30 * 60_000) },
    })
    return { text, handoff: false }
}

async function handoff(database: PrismaClient, input: BookingIntakeInput, text: string): Promise<BookingIntakeReply> {
    await database.receptionistBookingIntake.deleteMany({ where: { conversationId: input.conversationId } })
    await database.conversation.updateMany({ where: { id: input.conversationId, organizationId: input.organizationId }, data: { status: 'HANDED_OFF' } })
    await database.auditLog.create({ data: { organizationId: input.organizationId, action: 'conversation.handoff.requested', entityType: 'Conversation', entityId: input.conversationId, metadata: { module: 'receptionist', reason: text } } })
    return { text, handoff: true }
}

function matchService(text: string, services: readonly { id: string; name: string; slug: string }[]) {
    const value = compact(text)
    return services.find((service) => value.includes(compact(service.name)) || value.includes(compact(service.slug)) || compact(service.name).includes(value))
}

function parseDate(text: string): string | undefined {
    const explicit = text.match(/\b(20\d{2}-\d{2}-\d{2})\b/)?.[1]
    if (explicit && !Number.isNaN(Date.parse(`${explicit}T00:00:00`))) return explicit
    const now = new Date()
    if (/\btomorrow\b/i.test(text)) now.setDate(now.getDate() + 1)
    else if (!/\btoday\b/i.test(text)) return undefined
    return now.toISOString().slice(0, 10)
}

function parseTime(text: string): number | undefined {
    const match = text.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/i)
    if (!match) return undefined
    let hour = Number(match[1])
    const minute = Number(match[2] ?? 0)
    if (minute > 59) return undefined
    if (match[3]?.toLowerCase() === 'pm' && hour < 12) hour += 12
    if (match[3]?.toLowerCase() === 'am' && hour === 12) hour = 0
    return hour < 24 ? hour * 60 + minute : undefined
}

function recordAttempt(value: unknown, step: BookingStep): Record<string, number> {
    const attempts = typeof value === 'object' && value !== null && !Array.isArray(value) ? { ...(value as Record<string, number>) } : {}
    attempts[step] = (attempts[step] ?? 0) + 1
    return attempts
}

function compact(value: string): string { return value.toLowerCase().replace(/[^a-z0-9]+/g, '') }
function localMinutes(value: Date): number { const date = new Date(value.getTime() + 60 * 60_000); return date.getUTCHours() * 60 + date.getUTCMinutes() }
function formatSlots(slots: readonly AvailabilitySlot[]): string { return slots.slice(0, 6).map((slot, index) => `${index + 1}) ${formatTime(slot.startAt)}`).join(', ') }
function formatSlot(slot: AvailabilitySlot): string { return `${formatDate(slot.startAt)} at ${formatTime(slot.startAt)}` }
function formatTime(value: Date): string { const minutes = localMinutes(value); const hour = Math.floor(minutes / 60); return `${String(hour).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}` }
function formatDate(value: Date): string { return new Intl.DateTimeFormat('en-NG', { dateStyle: 'medium', timeZone: 'Africa/Lagos' }).format(value) }
