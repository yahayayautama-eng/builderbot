import type { PrismaClient } from '@platform/database'
import type { InboundMessageJob } from '@platform/shared-types'
import { describe, expect, it, vi } from 'vitest'

import { processInboundMessage } from './pipeline'

describe('inbound message pipeline', () => {
    it('generates and stores one reply, then skips a duplicate job', async () => {
        const inbound = { id: 'message-1', direction: 'INBOUND', text: 'Hello', externalId: 'external-1', metadata: {} }
        const conversation = {
            id: 'conversation-1',
            organizationId: 'org-1',
            status: 'ACTIVE',
            lastInboundAt: new Date(),
            contact: { externalId: 'customer-1' },
            channelAccount: { externalId: 'channel-1' },
            messages: [inbound],
        }
        const database = {
            conversation: {
                findUnique: vi
                    .fn()
                    .mockResolvedValueOnce(conversation)
                    .mockResolvedValueOnce({
                        ...conversation,
                        messages: [
                            inbound,
                            {
                                id: 'reply-db-1',
                                direction: 'OUTBOUND',
                                text: 'Hi there',
                                externalId: 'reply-1',
                                metadata: { replyToMessageId: 'message-1' },
                            },
                        ],
                    }),
                findFirst: vi.fn().mockResolvedValue(conversation),
                update: vi.fn(),
            },
            message: { upsert: vi.fn() },
            organization: {
                findUnique: vi.fn().mockResolvedValue({ aiMonthlyCapNgn: 10_000, aiRedactionRelaxed: false }),
            },
            aiUsage: { aggregate: vi.fn().mockResolvedValue({ _sum: { costNgn: 0 } }), create: vi.fn() },
            auditLog: { create: vi.fn() },
            $transaction: vi.fn().mockResolvedValue([]),
        } as unknown as PrismaClient
        const ai = {
            name: 'test-ai',
            generateReply: vi.fn().mockResolvedValue({ provider: 'test-ai', model: 'test', text: 'Hi there' }),
        }
        const messaging = {
            name: 'test-messaging',
            parseInbound: vi.fn(),
            sendText: vi.fn().mockResolvedValue({ externalMessageId: 'reply-1' }),
        }
        const job: InboundMessageJob = {
            organizationId: 'org-1',
            channelAccountId: 'channel-db-1',
            conversationId: 'conversation-1',
            messageId: 'message-1',
        }

        await processInboundMessage(job, { database, ai, resolveMessaging: () => messaging as never })
        await processInboundMessage(job, { database, ai, resolveMessaging: () => messaging as never })

        expect(ai.generateReply).toHaveBeenCalledTimes(1)
        expect(messaging.sendText).toHaveBeenCalledTimes(1)
        expect(database.$transaction).toHaveBeenCalledTimes(1)
    })

    it('creates a tenant-scoped CRM lead when CRM pilot mode is enabled', async () => {
        const inbound = {
            id: 'message-crm-1',
            direction: 'INBOUND',
            text: 'I want pricing',
            externalId: 'external-crm-1',
            metadata: {},
        }
        const conversation = {
            id: 'conversation-crm-1',
            organizationId: 'org-crm-1',
            contactId: 'contact-crm-1',
            status: 'ACTIVE',
            lastInboundAt: new Date(),
            contact: { id: 'contact-crm-1', externalId: 'customer-crm-1' },
            channelAccount: { externalId: 'channel-crm-1' },
            messages: [inbound],
        }
        const database = {
            conversation: {
                findUnique: vi.fn().mockResolvedValue(conversation),
                findFirst: vi.fn().mockResolvedValue(conversation),
                update: vi.fn(),
            },
            contact: { findFirst: vi.fn().mockResolvedValue({ id: 'contact-crm-1' }) },
            crmLead: { upsert: vi.fn().mockResolvedValue({ id: 'lead-crm-1' }) },
            entitlement: { findUnique: vi.fn().mockResolvedValue({ enabled: true, expiresAt: null }) },
            featureFlag: { findMany: vi.fn().mockResolvedValue([]) },
            message: { upsert: vi.fn() },
            organization: {
                findUnique: vi.fn().mockResolvedValue({ aiMonthlyCapNgn: 10_000, aiRedactionRelaxed: false }),
            },
            aiUsage: { aggregate: vi.fn().mockResolvedValue({ _sum: { costNgn: 0 } }), create: vi.fn() },
            auditLog: { create: vi.fn() },
            $transaction: vi.fn().mockResolvedValue([]),
        } as unknown as PrismaClient
        const ai = {
            name: 'test-ai',
            generateReply: vi.fn().mockResolvedValue({ provider: 'test-ai', model: 'test', text: 'Thanks' }),
        }
        const messaging = {
            name: 'test-messaging',
            parseInbound: vi.fn(),
            sendText: vi.fn().mockResolvedValue({ externalMessageId: 'reply-crm-1' }),
        }

        await processInboundMessage(
            {
                organizationId: 'org-crm-1',
                channelAccountId: 'channel-crm-db-1',
                conversationId: conversation.id,
                messageId: inbound.id,
            },
            { database, ai, resolveMessaging: () => messaging as never, crmPilotMode: true }
        )

        expect(database.crmLead.upsert).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { organizationId_contactId: { organizationId: 'org-crm-1', contactId: 'contact-crm-1' } },
            })
        )
    })
})
