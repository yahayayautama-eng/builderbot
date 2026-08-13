import { getDatabase } from '@platform/database'
import { randomUUID } from 'node:crypto'
import { afterAll, describe, expect, it } from 'vitest'

import { summarizeConversation } from './index'

const integrationEnabled = process.env.RUN_PLATFORM_DB_TESTS === '1' && Boolean(process.env.DATABASE_URL)
const integrationSuite = integrationEnabled ? describe : describe.skip

integrationSuite('CRM safe conversation summary', () => {
    const database = getDatabase()

    afterAll(async () => database.$disconnect())

    it('persists a redacted AI qualification summary for the tenant conversation', async () => {
        const organization = await database.organization.create({ data: { name: 'CRM Summary Test', slug: `crm-summary-${randomUUID()}` } })
        const contact = await database.contact.create({ data: { organizationId: organization.id, externalId: `customer-${randomUUID()}` } })
        const channel = await database.channelAccount.create({ data: { organizationId: organization.id, provider: 'twilio', externalId: `channel-${randomUUID()}` } })
        const conversation = await database.conversation.create({ data: { organizationId: organization.id, channelAccountId: channel.id, contactId: contact.id, externalId: `conversation-${randomUUID()}` } })
        await database.message.create({ data: { organizationId: organization.id, conversationId: conversation.id, externalId: `message-${randomUUID()}`, direction: 'INBOUND', text: 'I need pricing for a support plan. My phone is 08012345678.' } })
        try {
            const result = await summarizeConversation(database, { name: 'test-ai', generateReply: async () => ({ provider: 'test-ai', model: 'test-model', text: '{"summary":"Customer asks for support plan pricing.","intent":"pricing","qualificationScore":72}' }) }, { organizationId: organization.id, conversationId: conversation.id })
            expect(result).toEqual({ summary: 'Customer asks for support plan pricing.', intent: 'pricing', qualificationScore: 72 })
            expect(await database.crmConversationSummary.count({ where: { organizationId: organization.id, conversationId: conversation.id } })).toBe(1)
            expect((await database.crmLead.findUniqueOrThrow({ where: { organizationId_contactId: { organizationId: organization.id, contactId: contact.id } } })).status).toBe('QUALIFIED')
        } finally {
            await database.organization.delete({ where: { id: organization.id } })
        }
    }, 120000)
})
