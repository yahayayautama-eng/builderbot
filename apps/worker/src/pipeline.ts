import { AISafetyError, generateWithSafety } from '@platform/ai'
import { upsertWhatsAppLead } from '@platform/crm'
import { hasOrganizationCapability, type PrismaClient } from '@platform/database'
import { assertWhatsAppFreeformAllowed } from '@platform/providers'
import type { AIProvider, InboundMessageJob, PlatformEvent, SendMessageJob } from '@platform/shared-types'

import { runBookingIntake } from './booking-intake'
import { runTicketIntake } from './helpdesk-intake'
import type { MessagingResolver } from './messaging'
import { runRestaurantOrdering } from './restaurant-ordering'

export type PipelineDependencies = {
    database: PrismaClient
    ai: AIProvider
    /** Resolved per conversation: each tenant may send through its own provider account. */
    resolveMessaging: MessagingResolver
    emitEvent?: (event: PlatformEvent) => Promise<void>
    helpdeskPilotMode?: boolean
    receptionistPilotMode?: boolean
    crmPilotMode?: boolean
    restaurantPilotMode?: boolean
}

type ConversationMessage = {
    id: string
    direction: 'INBOUND' | 'OUTBOUND'
    text: string | null
    externalId: string
    metadata: unknown
}

const CONVERSATION_SYSTEM_PROMPT = 'You are a helpful customer support assistant. Keep replies concise and clear.'

export async function generateReplyForInboundMessage(
    job: InboundMessageJob,
    dependencies: PipelineDependencies
): Promise<SendMessageJob | undefined> {
    const conversation = await dependencies.database.conversation.findUnique({
        where: { id: job.conversationId },
        include: { contact: true, channelAccount: true, messages: { orderBy: { createdAt: 'asc' } } },
    })
    if (!conversation || conversation.organizationId !== job.organizationId || conversation.status !== 'ACTIVE')
        return undefined

    const messages = conversation.messages as ConversationMessage[]
    const inbound = messages.find(
        (message: ConversationMessage) => message.id === job.messageId && message.direction === 'INBOUND'
    )
    if (!inbound || !inbound.text) return undefined
    const alreadyReplied = messages.some((message: ConversationMessage) => {
        if (message.direction !== 'OUTBOUND') return false
        const metadata = message.metadata as { replyToMessageId?: unknown }
        return metadata.replyToMessageId === inbound.id
    })
    if (alreadyReplied) return undefined

    if (
        dependencies.crmPilotMode &&
        (await hasOrganizationCapability(dependencies.database, conversation.organizationId, 'crm'))
    ) {
        await upsertWhatsAppLead(dependencies.database, {
            organizationId: conversation.organizationId,
            contactId: conversation.contactId,
        })
    }

    if (
        dependencies.restaurantPilotMode &&
        (await hasOrganizationCapability(dependencies.database, conversation.organizationId, 'restaurant'))
    ) {
        const ordering = await runRestaurantOrdering(dependencies.database, {
            organizationId: conversation.organizationId,
            conversationId: conversation.id,
            contactId: conversation.contact.id,
            messageId: inbound.id,
            text: inbound.text,
        })
        return {
            organizationId: conversation.organizationId,
            conversationId: conversation.id,
            sourceMessageId: inbound.id,
            accountExternalId: conversation.channelAccount.externalId,
            recipientExternalId: conversation.contact.externalId,
            replyToExternalId: inbound.externalId,
            text: ordering.text,
            provider: 'restaurant',
            model: 'commerce',
        }
    }

    if (
        dependencies.receptionistPilotMode &&
        (await hasOrganizationCapability(dependencies.database, conversation.organizationId, 'receptionist'))
    ) {
        const intake = await runBookingIntake(dependencies.database, {
            organizationId: conversation.organizationId,
            conversationId: conversation.id,
            contactId: conversation.contact.id,
            messageId: inbound.id,
            text: inbound.text,
        })
        return {
            organizationId: conversation.organizationId,
            conversationId: conversation.id,
            sourceMessageId: inbound.id,
            accountExternalId: conversation.channelAccount.externalId,
            recipientExternalId: conversation.contact.externalId,
            replyToExternalId: inbound.externalId,
            text: intake.text,
            provider: 'receptionist',
            model: 'booking-intake',
        }
    }
    if (
        dependencies.helpdeskPilotMode &&
        (await hasOrganizationCapability(dependencies.database, conversation.organizationId, 'helpdesk'))
    ) {
        const intake = await runTicketIntake(dependencies.database, {
            organizationId: conversation.organizationId,
            conversationId: conversation.id,
            contactId: conversation.contact.id,
            messageId: inbound.id,
            text: inbound.text,
        })
        return {
            organizationId: conversation.organizationId,
            conversationId: conversation.id,
            sourceMessageId: inbound.id,
            accountExternalId: conversation.channelAccount.externalId,
            recipientExternalId: conversation.contact.externalId,
            replyToExternalId: inbound.externalId,
            text: intake.text,
            provider: 'helpdesk',
            model: 'intake',
        }
    }

    let reply
    try {
        const turns = messages.flatMap((message: ConversationMessage) =>
            message.text
                ? [
                      {
                          role: message.direction === 'INBOUND' ? ('user' as const) : ('assistant' as const),
                          content: message.text,
                      },
                  ]
                : []
        )
        reply = await generateWithSafety(dependencies.database, dependencies.ai, {
            organizationId: conversation.organizationId,
            conversationId: conversation.id,
            systemPrompt: CONVERSATION_SYSTEM_PROMPT,
            turns,
        })
    } catch (error) {
        await dependencies.database.message
            .update({ where: { id: inbound.id }, data: { status: 'FAILED' } })
            .catch(() => undefined)
        if (error instanceof AISafetyError)
            await dependencies.database.conversation
                .update({ where: { id: conversation.id }, data: { status: 'HANDED_OFF' } })
                .catch(() => undefined)
        await dependencies.emitEvent?.({
            name: 'ai.run.failed',
            organizationId: conversation.organizationId,
            aggregateId: conversation.id,
            metadata: { error: error instanceof Error ? error.message : 'AI generation failed' },
        })
        throw error
    }
    await dependencies.emitEvent?.({
        name: 'ai.run.completed',
        organizationId: conversation.organizationId,
        aggregateId: conversation.id,
        metadata: { provider: reply.provider, model: reply.model },
    })
    return {
        organizationId: conversation.organizationId,
        conversationId: conversation.id,
        sourceMessageId: inbound.id,
        accountExternalId: conversation.channelAccount.externalId,
        recipientExternalId: conversation.contact.externalId,
        replyToExternalId: inbound.externalId,
        text: reply.text,
        provider: reply.provider,
        model: reply.model,
    }
}

export async function sendGeneratedReply(job: SendMessageJob, dependencies: PipelineDependencies): Promise<void> {
    const conversation = await dependencies.database.conversation.findFirst({
        where: { id: job.conversationId, organizationId: job.organizationId },
        include: { messages: true, channelAccount: true },
    })
    if (
        !conversation ||
        (conversation.status !== 'ACTIVE' &&
            !(conversation.status === 'HANDED_OFF' && ['helpdesk', 'receptionist'].includes(job.provider)))
    )
        return
    assertWhatsAppFreeformAllowed(conversation.lastInboundAt)
    const messages = conversation.messages as ConversationMessage[]
    if (
        messages.some((message: ConversationMessage) => {
            if (message.direction !== 'OUTBOUND') return false
            const metadata = message.metadata as { replyToMessageId?: unknown }
            return metadata.replyToMessageId === job.sourceMessageId
        })
    )
        return

    let sent
    try {
        sent = await dependencies
            .resolveMessaging(conversation.channelAccount)
            .sendText({
                accountExternalId: job.accountExternalId,
                recipientExternalId: job.recipientExternalId,
                text: job.text,
                replyToExternalId: job.replyToExternalId,
            })
    } catch (error) {
        await dependencies.database.message
            .update({ where: { id: job.sourceMessageId }, data: { status: 'FAILED' } })
            .catch(() => undefined)
        await dependencies.emitEvent?.({
            name: 'conversation.message.failed',
            organizationId: conversation.organizationId,
            aggregateId: conversation.id,
            metadata: { error: error instanceof Error ? error.message : 'Message send failed' },
        })
        throw error
    }
    await dependencies.database.$transaction([
        dependencies.database.message.upsert({
            where: {
                conversationId_externalId: { conversationId: conversation.id, externalId: sent.externalMessageId },
            },
            update: {},
            create: {
                organizationId: conversation.organizationId,
                conversationId: conversation.id,
                externalId: sent.externalMessageId,
                direction: 'OUTBOUND',
                status: 'SENT',
                text: job.text,
                metadata: { provider: job.provider, model: job.model, replyToMessageId: job.sourceMessageId },
            },
        }),
        dependencies.database.conversation.update({
            where: { id: conversation.id },
            data: { lastMessageAt: new Date() },
        }),
    ])
    await dependencies.emitEvent?.({
        name: 'conversation.message.sent',
        organizationId: conversation.organizationId,
        aggregateId: conversation.id,
        metadata: { externalMessageId: sent.externalMessageId },
    })
}

export async function processInboundMessage(job: InboundMessageJob, dependencies: PipelineDependencies): Promise<void> {
    const generated = await generateReplyForInboundMessage(job, dependencies)
    if (generated) await sendGeneratedReply(generated, dependencies)
}
