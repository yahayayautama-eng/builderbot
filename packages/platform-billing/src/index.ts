import type { PrismaClient } from '@platform/database'
import { type BillingPlanDefinition, PLAN_DEFINITIONS } from '@platform/shared-types'
import { createHmac, timingSafeEqual } from 'node:crypto'

export { type BillingPlanDefinition, PLAN_DEFINITIONS }

export type BillingDatabase = Pick<
    PrismaClient,
    | 'billingPlan'
    | 'organizationSubscription'
    | 'onboardingState'
    | 'entitlement'
    | 'billingTransaction'
    | 'auditLog'
    | 'aiUsage'
    | 'organization'
    | 'organizationMembership'
    | 'channelAccount'
    | 'conversation'
>

export class BillingError extends Error {
    public readonly statusCode: number
    public constructor(message: string, statusCode = 400) {
        super(message)
        this.name = 'BillingError'
        this.statusCode = statusCode
    }
}

export async function ensureOrganizationBilling(
    database: BillingDatabase,
    organizationId: string,
    planKey = 'platform-pilot'
) {
    const definition = PLAN_DEFINITIONS.find((item) => item.key === planKey)
    if (!definition) throw new BillingError('Billing plan not found', 404)
    const plan = await database.billingPlan.upsert({
        where: { key: definition.key },
        update: {
            name: definition.name,
            monthlyPriceKobo: definition.monthlyPriceKobo,
            trialDays: definition.trialDays,
            limits: definition.limits,
            entitlementKeys: definition.entitlementKeys,
            isActive: true,
        },
        create: {
            key: definition.key,
            name: definition.name,
            monthlyPriceKobo: definition.monthlyPriceKobo,
            trialDays: definition.trialDays,
            limits: definition.limits,
            entitlementKeys: definition.entitlementKeys,
        },
    })
    const existing = await database.organizationSubscription.findUnique({
        where: { organizationId },
        select: { id: true },
    })
    const now = new Date()
    const trialEndsAt = new Date(now.getTime() + definition.trialDays * 86_400_000)
    const subscription = existing
        ? await database.organizationSubscription.update({ where: { organizationId }, data: { planId: plan.id } })
        : await database.organizationSubscription.create({
              data: {
                  organizationId,
                  planId: plan.id,
                  status: 'TRIALING',
                  currentPeriodStart: now,
                  currentPeriodEnd: trialEndsAt,
                  trialEndsAt,
              },
          })
    await database.onboardingState.upsert({ where: { organizationId }, update: {}, create: { organizationId } })
    await database.entitlement.createMany({
        data: definition.entitlementKeys.map((key) => ({ organizationId, key, enabled: true })),
        skipDuplicates: true,
    })
    return subscription
}

export async function getBillingSnapshot(database: BillingDatabase, organizationId: string): Promise<unknown> {
    const subscription = await database.organizationSubscription.findUnique({
        where: { organizationId },
        include: { plan: true, transactions: { orderBy: { createdAt: 'desc' }, take: 10 } },
    })
    if (!subscription) return null
    const monthStart = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1))
    const [ai, members, channels, conversations] = await Promise.all([
        database.aiUsage.aggregate({
            where: { organizationId, createdAt: { gte: monthStart } },
            _sum: { costNgn: true, inputTokens: true, outputTokens: true },
        }),
        database.organizationMembership.count({ where: { organizationId, status: 'ACTIVE' } }),
        database.channelAccount.count({ where: { organizationId, isActive: true } }),
        database.conversation.count({ where: { organizationId, createdAt: { gte: monthStart } } }),
    ])
    return {
        subscription,
        usage: {
            aiCostNgn: Number(ai._sum.costNgn ?? 0),
            inputTokens: ai._sum.inputTokens ?? 0,
            outputTokens: ai._sum.outputTokens ?? 0,
            members,
            channels,
            conversations,
        },
    }
}

export async function updateOnboarding(
    database: BillingDatabase,
    organizationId: string,
    steps: string[]
): Promise<{ id: string; organizationId: string; completedSteps: unknown; completedAt: Date | null }> {
    const safeSteps = [...new Set(steps.map((step) => step.trim()).filter(Boolean))].slice(0, 50)
    return database.onboardingState.upsert({
        where: { organizationId },
        update: { completedSteps: safeSteps, completedAt: safeSteps.length ? new Date() : null },
        create: { organizationId, completedSteps: safeSteps, completedAt: safeSteps.length ? new Date() : null },
        select: { id: true, organizationId: true, completedSteps: true, completedAt: true },
    })
}

export async function initializePaystackSubscription(input: {
    secretKey: string
    baseUrl: string
    amountKobo: number
    email: string
    reference: string
    planCode?: string
    metadata: Record<string, string>
    callbackUrl?: string
}) {
    const response = await fetch(`${input.baseUrl.replace(/\/$/, '')}/transaction/initialize`, {
        method: 'POST',
        headers: { authorization: `Bearer ${input.secretKey}`, 'content-type': 'application/json' },
        body: JSON.stringify({
            amount: String(input.amountKobo),
            email: input.email,
            currency: 'NGN',
            reference: input.reference,
            ...(input.planCode ? { plan: input.planCode } : {}),
            metadata: JSON.stringify(input.metadata),
            ...(input.callbackUrl ? { callback_url: input.callbackUrl } : {}),
        }),
    })
    const body = (await response.json().catch(() => ({}))) as {
        status?: boolean
        message?: string
        data?: { authorization_url?: string; access_code?: string; reference?: string }
    }
    if (!response.ok || !body.status || !body.data?.authorization_url || !body.data.access_code || !body.data.reference)
        throw new BillingError(
            body.message || `Paystack checkout initialization failed with status ${response.status}`,
            502
        )
    return {
        authorizationUrl: body.data.authorization_url,
        accessCode: body.data.access_code,
        reference: body.data.reference,
    }
}

export async function verifyPaystackTransaction(input: { secretKey: string; baseUrl: string; reference: string }) {
    const response = await fetch(
        `${input.baseUrl.replace(/\/$/, '')}/transaction/verify/${encodeURIComponent(input.reference)}`,
        { headers: { authorization: `Bearer ${input.secretKey}` } }
    )
    const body = (await response.json().catch(() => ({}))) as {
        status?: boolean
        message?: string
        data?: { status?: string; reference?: string; amount?: number }
    }
    if (
        !response.ok ||
        !body.status ||
        !body.data?.status ||
        !body.data.reference ||
        typeof body.data.amount !== 'number'
    )
        throw new BillingError(body.message || `Paystack verification failed with status ${response.status}`, 502)
    return { status: body.data.status, reference: body.data.reference, amountKobo: body.data.amount }
}

export function verifyPaystackWebhook(rawBody: string, signature: string | undefined, secretKey: string): boolean {
    if (!rawBody || !signature || !secretKey) return false
    const expected = createHmac('sha512', secretKey).update(rawBody).digest('hex')
    const supplied = Buffer.from(signature)
    const actual = Buffer.from(expected)
    return supplied.length === actual.length && timingSafeEqual(supplied, actual)
}
