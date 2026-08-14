import { getDatabase } from '@platform/database'
import { randomUUID } from 'node:crypto'
import { afterAll, describe, expect, it } from 'vitest'

import { runBookingIntake } from './booking-intake'

const integrationEnabled = process.env.RUN_PLATFORM_DB_TESTS === '1' && Boolean(process.env.DATABASE_URL)
const integrationSuite = integrationEnabled ? describe : describe.skip

integrationSuite('Receptionist WhatsApp booking', () => {
    const database = getDatabase()

    afterAll(async () => database.$disconnect())

    it('offers database availability, books a slot, and deduplicates confirmation delivery', async () => {
        const organization = await database.organization.create({
            data: { name: 'Receptionist Test', slug: `receptionist-${randomUUID()}` },
        })
        await database.entitlement.create({
            data: { organizationId: organization.id, key: 'receptionist', enabled: true },
        })
        const contact = await database.contact.create({
            data: { organizationId: organization.id, externalId: `contact-${randomUUID()}` },
        })
        const channel = await database.channelAccount.create({
            data: { organizationId: organization.id, provider: 'twilio', externalId: `channel-${randomUUID()}` },
        })
        const conversation = await database.conversation.create({
            data: {
                organizationId: organization.id,
                channelAccountId: channel.id,
                contactId: contact.id,
                externalId: `conversation-${randomUUID()}`,
            },
        })
        try {
            const service = await database.receptionistService.create({
                data: {
                    organizationId: organization.id,
                    name: 'Consultation',
                    slug: 'consultation',
                    durationMinutes: 60,
                },
            })
            const staff = await database.receptionistStaff.create({
                data: {
                    organizationId: organization.id,
                    displayName: 'Dr. Ada',
                    services: { create: { serviceId: service.id } },
                },
            })
            await database.receptionistStaffSchedule.create({
                data: {
                    organizationId: organization.id,
                    staffId: staff.id,
                    dayOfWeek: 1,
                    startMinute: 540,
                    endMinute: 600,
                },
            })
            const first = await runBookingIntake(database, {
                organizationId: organization.id,
                conversationId: conversation.id,
                contactId: contact.id,
                messageId: randomUUID(),
                text: 'I need a consultation',
            })
            expect(first.text).toContain('date')
            const second = await runBookingIntake(database, {
                organizationId: organization.id,
                conversationId: conversation.id,
                contactId: contact.id,
                messageId: randomUUID(),
                text: '2099-01-05',
            })
            expect(second.text).toContain('09:00')
            const confirmationId = randomUUID()
            const third = await runBookingIntake(database, {
                organizationId: organization.id,
                conversationId: conversation.id,
                contactId: contact.id,
                messageId: confirmationId,
                text: '1',
            })
            expect(third.text).toContain('book')
            const booked = await runBookingIntake(database, {
                organizationId: organization.id,
                conversationId: conversation.id,
                contactId: contact.id,
                messageId: confirmationId,
                text: 'Yes',
            })
            expect(booked.text).toContain('Booked:')
            const duplicate = await runBookingIntake(database, {
                organizationId: organization.id,
                conversationId: conversation.id,
                contactId: contact.id,
                messageId: confirmationId,
                text: 'Yes',
            })
            expect(duplicate.text).toContain('already booked')
            expect(await database.receptionistAppointment.count({ where: { organizationId: organization.id } })).toBe(1)
        } finally {
            await database.organization.delete({ where: { id: organization.id } })
        }
    }, 120000)
})
