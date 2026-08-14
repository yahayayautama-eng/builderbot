import { getDatabase } from '@platform/database'
import { randomUUID } from 'node:crypto'
import { afterAll, describe, expect, it } from 'vitest'

import { createHelpdeskTicketFromInbound, runTicketIntake } from './helpdesk-intake'

const integrationEnabled = process.env.RUN_PLATFORM_DB_TESTS === '1' && Boolean(process.env.DATABASE_URL)
const integrationSuite = integrationEnabled ? describe : describe.skip

integrationSuite('Helpdesk WhatsApp intake', () => {
    const database = getDatabase()

    afterAll(async () => database.$disconnect())

    it('creates a deduplicated ICT ticket from a support message', async () => {
        const organization = await database.organization.create({
            data: { name: 'Intake Test', slug: `intake-${randomUUID()}` },
        })
        await database.entitlement.create({ data: { organizationId: organization.id, key: 'helpdesk', enabled: true } })
        const contact = await database.contact.create({
            data: { organizationId: organization.id, externalId: `contact-${randomUUID()}` },
        })
        try {
            const department = await database.helpdeskDepartment.create({
                data: { organizationId: organization.id, code: 'ICT', name: 'ICT', slug: 'ict' },
            })
            const category = await database.helpdeskCategory.create({
                data: { organizationId: organization.id, departmentId: department.id, name: 'Wi-Fi', slug: 'wi-fi' },
            })
            await database.helpdeskSlaPolicy.create({
                data: {
                    organizationId: organization.id,
                    name: 'Normal',
                    priority: 'NORMAL',
                    firstResponseMinutes: 60,
                    resolutionMinutes: 480,
                },
            })
            const input = {
                organizationId: organization.id,
                contactId: contact.id,
                messageId: randomUUID(),
                text: "My laptop can't connect to office Wi-Fi",
            }
            const first = await createHelpdeskTicketFromInbound(database, input)
            const second = await createHelpdeskTicketFromInbound(database, input)
            expect(first?.ticketNumber).toBe(second?.ticketNumber)
            expect(await database.helpdeskTicket.count({ where: { organizationId: organization.id } })).toBe(1)
            expect(category.id).toBeTruthy()
        } finally {
            await database.organization.delete({ where: { id: organization.id } })
        }
    }, 120000)

    it('fills conversational intake slots, confirms, and deduplicates the completed message', async () => {
        const organization = await database.organization.create({
            data: { name: 'Conversational Intake Test', slug: `intake-flow-${randomUUID()}` },
        })
        await database.entitlement.create({ data: { organizationId: organization.id, key: 'helpdesk', enabled: true } })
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
            const department = await database.helpdeskDepartment.create({
                data: { organizationId: organization.id, code: 'ICT', name: 'ICT', slug: 'ict' },
            })
            await database.helpdeskCategory.create({
                data: { organizationId: organization.id, departmentId: department.id, name: 'Wi-Fi', slug: 'wi-fi' },
            })
            await database.helpdeskSlaPolicy.create({
                data: {
                    organizationId: organization.id,
                    name: 'Normal',
                    priority: 'NORMAL',
                    firstResponseMinutes: 60,
                    resolutionMinutes: 480,
                },
            })
            const first = await runTicketIntake(database, {
                organizationId: organization.id,
                conversationId: conversation.id,
                contactId: contact.id,
                messageId: randomUUID(),
                text: 'The ICT WiFi keeps dropping in the office',
            })
            expect(first.text).toContain('confirm')
            const confirmationId = randomUUID()
            const created = await runTicketIntake(database, {
                organizationId: organization.id,
                conversationId: conversation.id,
                contactId: contact.id,
                messageId: confirmationId,
                text: 'Yes, confirm',
            })
            expect(created.ticketNumber).toMatch(/^ICT-\d{4}-000001$/)
            const duplicate = await runTicketIntake(database, {
                organizationId: organization.id,
                conversationId: conversation.id,
                contactId: contact.id,
                messageId: confirmationId,
                text: 'Yes, confirm',
            })
            expect(duplicate.ticketNumber).toBe(created.ticketNumber)
            expect(await database.helpdeskTicket.count({ where: { organizationId: organization.id } })).toBe(1)
        } finally {
            await database.organization.delete({ where: { id: organization.id } })
        }
    }, 120000)
})
