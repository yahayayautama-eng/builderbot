import { generateWithSafety } from '@platform/ai'
import type { PrismaClient } from '@platform/database'
import type { AIProvider } from '@platform/shared-types'

export async function upsertWhatsAppLead(database: PrismaClient, input: { organizationId: string; contactId: string }): Promise<{ id: string }> {
    const contact = await database.contact.findFirst({ where: { id: input.contactId, organizationId: input.organizationId }, select: { id: true } })
    if (!contact) throw new Error('Contact not found for CRM lead')
    const now = new Date()
    const lead = await database.crmLead.upsert({
        where: { organizationId_contactId: { organizationId: input.organizationId, contactId: input.contactId } },
        update: { lastContactAt: now },
        create: { organizationId: input.organizationId, contactId: input.contactId, source: 'WHATSAPP', firstContactAt: now, lastContactAt: now },
        select: { id: true },
    })
    return lead
}

export async function summarizeConversation(database: PrismaClient, provider: AIProvider, input: { organizationId: string; conversationId: string }): Promise<{ summary: string; intent: string | null; qualificationScore: number | null }> {
    const conversation = await database.conversation.findFirst({
        where: { id: input.conversationId, organizationId: input.organizationId },
        include: { contact: true, messages: { orderBy: { createdAt: 'asc' }, take: 40 } },
    })
    if (!conversation) throw new Error('Conversation not found')
    const lead = await upsertWhatsAppLead(database, { organizationId: input.organizationId, contactId: conversation.contactId })
    const turns = conversation.messages.flatMap((message) => message.text ? [{ role: message.direction === 'INBOUND' ? 'user' as const : 'assistant' as const, content: message.text }] : [])
    const reply = await generateWithSafety(database, provider, {
        organizationId: input.organizationId,
        conversationId: input.conversationId,
        systemPrompt: 'Summarize the customer conversation for a sales agent. Do not invent facts. Return JSON only with summary, intent, and qualificationScore from 0 to 100. Never include phone numbers, email addresses, credentials, or secrets.',
        turns,
    })
    const parsed = parseSummary(reply.text)
    await database.$transaction([
        database.crmConversationSummary.upsert({
            where: { organizationId_conversationId: { organizationId: input.organizationId, conversationId: input.conversationId } },
            update: { leadId: lead.id, summary: parsed.summary, intent: parsed.intent, qualificationScore: parsed.qualificationScore, provider: reply.provider, model: reply.model },
            create: { organizationId: input.organizationId, conversationId: input.conversationId, leadId: lead.id, summary: parsed.summary, intent: parsed.intent, qualificationScore: parsed.qualificationScore, provider: reply.provider, model: reply.model },
        }),
        database.crmLead.update({ where: { id: lead.id }, data: { qualificationScore: parsed.qualificationScore, qualificationSummary: parsed.summary, status: parsed.qualificationScore !== null && parsed.qualificationScore >= 60 ? 'QUALIFIED' : parsed.qualificationScore !== null && parsed.qualificationScore <= 30 ? 'UNQUALIFIED' : undefined } }),
        database.auditLog.create({ data: { organizationId: input.organizationId, action: 'crm.conversation.summarized', entityType: 'Conversation', entityId: input.conversationId, metadata: { provider: reply.provider, model: reply.model, qualificationScore: parsed.qualificationScore } } }),
    ])
    return parsed
}

function parseSummary(value: string): { summary: string; intent: string | null; qualificationScore: number | null } {
    const candidate = value.match(/\{[\s\S]*\}/)?.[0]
    if (candidate) {
        try {
            const parsed: unknown = JSON.parse(candidate)
            if (isRecord(parsed) && typeof parsed.summary === 'string' && parsed.summary.trim()) return { summary: parsed.summary.trim().slice(0, 4_000), intent: stringValue(parsed.intent), qualificationScore: scoreValue(parsed.qualificationScore) }
        } catch { /* fall through to safe plain-text fallback */ }
    }
    return { summary: value.trim().slice(0, 4_000) || 'No summary was generated.', intent: null, qualificationScore: null }
}

function isRecord(value: unknown): value is Record<string, unknown> { return typeof value === 'object' && value !== null }
function stringValue(value: unknown): string | null { return typeof value === 'string' && value.trim() ? value.trim().slice(0, 120) : null }
function scoreValue(value: unknown): number | null { return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.min(100, Math.round(value))) : null }
