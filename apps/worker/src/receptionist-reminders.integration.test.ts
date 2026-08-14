import { getDatabase } from '@platform/database'
import type {
    InboundMessage,
    MessagingProvider,
    SendTemplateInput,
    SendTextInput,
    SentMessage,
} from '@platform/shared-types'
import { randomUUID } from 'node:crypto'
import { afterAll, describe, expect, it } from 'vitest'

import { sendDueReceptionistReminders } from './receptionist-reminders'

const integrationEnabled = process.env.RUN_PLATFORM_DB_TESTS === '1' && Boolean(process.env.DATABASE_URL)
const integrationSuite = integrationEnabled ? describe : describe.skip

class FakeReminderProvider implements MessagingProvider {
    public readonly name = 'twilio'
    public textCalls = 0
    public templateCalls = 0

    parseInbound(_payload: unknown): InboundMessage[] {
        return []
    }
    async sendText(_input: SendTextInput): Promise<SentMessage> {
        this.textCalls += 1
        return { externalMessageId: `text-${randomUUID()}` }
    }
    async sendTemplate(_input: SendTemplateInput): Promise<SentMessage> {
        this.templateCalls += 1
        return { externalMessageId: `template-${randomUUID()}` }
    }
}

integrationSuite('Receptionist reminders', () => {
    const database = getDatabase()

    afterAll(async () => database.$disconnect())

    it('sends freeform reminders in-window and templates outside the service window', async () => {
        const organization = await database.organization.create({
            data: { name: 'Reminder Test', slug: `reminder-${randomUUID()}` },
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
        const service = await database.receptionistService.create({
            data: { organizationId: organization.id, name: 'Consultation', slug: 'consultation', durationMinutes: 30 },
        })
        const recentConversation = await database.conversation.create({
            data: {
                organizationId: organization.id,
                channelAccountId: channel.id,
                contactId: contact.id,
                externalId: `recent-${randomUUID()}`,
                lastInboundAt: new Date(),
            },
        })
        const oldConversation = await database.conversation.create({
            data: {
                organizationId: organization.id,
                channelAccountId: channel.id,
                contactId: contact.id,
                externalId: `old-${randomUUID()}`,
                lastInboundAt: new Date(Date.now() - 25 * 60 * 60_000),
            },
        })
        try {
            const recentAppointment = await database.receptionistAppointment.create({
                data: {
                    organizationId: organization.id,
                    contactId: contact.id,
                    serviceId: service.id,
                    conversationId: recentConversation.id,
                    startAt: new Date(Date.now() + 2 * 60 * 60_000),
                    endAt: new Date(Date.now() + 3 * 60 * 60_000),
                    status: 'CONFIRMED',
                },
            })
            const oldAppointment = await database.receptionistAppointment.create({
                data: {
                    organizationId: organization.id,
                    contactId: contact.id,
                    serviceId: service.id,
                    conversationId: oldConversation.id,
                    startAt: new Date(Date.now() + 2 * 60 * 60_000),
                    endAt: new Date(Date.now() + 3 * 60 * 60_000),
                    status: 'CONFIRMED',
                },
            })
            await database.receptionistReminder.createMany({
                data: [
                    {
                        organizationId: organization.id,
                        appointmentId: recentAppointment.id,
                        kind: 'RECENT',
                        scheduledFor: new Date(Date.now() - 60_000),
                    },
                    {
                        organizationId: organization.id,
                        appointmentId: oldAppointment.id,
                        kind: 'OLD',
                        scheduledFor: new Date(Date.now() - 60_000),
                    },
                ],
            })
            await database.messageTemplate.create({
                data: {
                    organizationId: organization.id,
                    contentSid: 'HXappointment',
                    friendlyName: 'appointment_reminder',
                    language: 'en',
                    category: 'UTILITY',
                    status: 'APPROVED',
                },
            })
            const provider = new FakeReminderProvider()
            expect(await sendDueReceptionistReminders(database, () => provider as never, new Date())).toBe(2)
            expect(provider.textCalls).toBe(1)
            expect(provider.templateCalls).toBe(1)
            expect(
                await database.receptionistReminder.count({
                    where: { organizationId: organization.id, status: 'SENT' },
                })
            ).toBe(2)
        } finally {
            await database.organization.delete({ where: { id: organization.id } })
        }
    }, 120000)
})
