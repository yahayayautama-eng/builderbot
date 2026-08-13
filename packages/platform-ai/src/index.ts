import type { PrismaClient } from '@platform/database'
import type { AIProvider, ConversationTurn, GenerateReplyInput, GeneratedReply } from '@platform/shared-types'

export const AI_SPEND_CAP_REACHED = 'AI_SPEND_CAP_REACHED'
export const AI_RUN_TIMEOUT = 'AI_RUN_TIMEOUT'

export class AISafetyError extends Error {
    public constructor(public readonly code: typeof AI_SPEND_CAP_REACHED | typeof AI_RUN_TIMEOUT, message: string) {
        super(message)
        this.name = 'AISafetyError'
    }
}

export type SafeGenerationInput = GenerateReplyInput & { organizationId: string; conversationId?: string }

export async function generateWithSafety(database: PrismaClient, provider: AIProvider, input: SafeGenerationInput, options: { timeoutMs?: number; costPer1kInputNgn?: number; costPer1kOutputNgn?: number } = {}): Promise<GeneratedReply> {
    const organization = await database.organization.findUnique({ where: { id: input.organizationId }, select: { aiMonthlyCapNgn: true, aiRedactionRelaxed: true } })
    if (!organization) throw new Error('Organization not found for AI run')
    const subscriptionDelegate = (database as PrismaClient & { organizationSubscription?: PrismaClient['organizationSubscription'] }).organizationSubscription
    const subscription = subscriptionDelegate ? await subscriptionDelegate.findUnique({ where: { organizationId: input.organizationId }, include: { plan: { select: { limits: true } } } }) : null
    const planCapNgn = getPlanCap(subscription?.plan?.limits)
    const configuredCaps = [organization.aiMonthlyCapNgn, planCapNgn].filter((cap) => cap > 0)
    const effectiveCapNgn = configuredCaps.length ? Math.min(...configuredCaps) : 0
    const monthStart = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1))
    const usage = await database.aiUsage.aggregate({ where: { organizationId: input.organizationId, createdAt: { gte: monthStart } }, _sum: { costNgn: true } })
    const usedNgn = Number(usage._sum.costNgn ?? 0)
    if (effectiveCapNgn > 0 && usedNgn >= effectiveCapNgn) throw new AISafetyError(AI_SPEND_CAP_REACHED, 'The organisation AI monthly safety cap has been reached')
    if (effectiveCapNgn > 0 && usedNgn >= effectiveCapNgn * 0.8) await database.auditLog.create({ data: { organizationId: input.organizationId, action: 'ai.spend.warning', entityType: 'Organization', entityId: input.organizationId, metadata: { usedNgn, capNgn: effectiveCapNgn } } })

    const safeInput = organization.aiRedactionRelaxed ? input : { ...input, turns: input.turns.map((turn) => ({ ...turn, content: redactText(turn.content) })) }
    const startedAt = Date.now()
    let reply: GeneratedReply
    try {
        reply = await withTimeout(provider.generateReply(safeInput), options.timeoutMs ?? 15_000)
    } catch (error) {
        const timeout = error instanceof AISafetyError && error.code === AI_RUN_TIMEOUT
        await recordUsage(database, input, provider.name, 'unknown', Date.now() - startedAt, 0, 0, 0, timeout ? 'TIMEOUT' : 'FAILED')
        throw error
    }
    const inputTokens = reply.usage?.inputTokens ?? estimateTokens(safeInput.turns)
    const outputTokens = reply.usage?.outputTokens ?? estimateTokens([{ role: 'assistant', content: reply.text }])
    const costNgn = inputTokens / 1000 * (options.costPer1kInputNgn ?? 0) + outputTokens / 1000 * (options.costPer1kOutputNgn ?? 0)
    await recordUsage(database, input, reply.provider, reply.model, Date.now() - startedAt, inputTokens, outputTokens, costNgn, 'COMPLETED')
    return reply
}

function getPlanCap(limits: unknown): number {
    if (!limits || typeof limits !== 'object' || Array.isArray(limits)) return 0
    const cap = (limits as { aiMonthlyCapNgn?: unknown }).aiMonthlyCapNgn
    return typeof cap === 'number' && Number.isFinite(cap) && cap > 0 ? cap : 0
}

export function redactText(value: string): string {
    return value
        .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[REDACTED_EMAIL]')
        .replace(/\b((?:staff|employee|emp)[\s:#-]+)[A-Z0-9-]{3,}\b/gi, '$1[REDACTED_STAFF_ID]')
        .replace(/\b\d{10,20}\b/g, '[REDACTED_NUMBER]')
}

async function recordUsage(database: PrismaClient, input: SafeGenerationInput, provider: string, model: string, latencyMs: number, inputTokens: number, outputTokens: number, costNgn: number, outcome: string): Promise<void> {
    await database.aiUsage.create({ data: { organizationId: input.organizationId, conversationId: input.conversationId, provider, model, latencyMs, inputTokens, outputTokens, costNgn, outcome } })
}

function estimateTokens(turns: readonly ConversationTurn[]): number {
    return Math.max(1, Math.ceil(turns.reduce((total, turn) => total + turn.content.length, 0) / 4))
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
    let timeout: ReturnType<typeof setTimeout> | undefined
    const deadline = new Promise<never>((_, reject) => {
        timeout = setTimeout(() => reject(new AISafetyError(AI_RUN_TIMEOUT, 'The AI run exceeded its safety time budget')), timeoutMs)
    })
    try {
        return await Promise.race([promise, deadline])
    } finally {
        if (timeout) clearTimeout(timeout)
    }
}
