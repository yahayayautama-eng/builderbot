import { getDatabase } from '@platform/database'
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { createApiApp } from './server'

const integrationEnabled = process.env.RUN_PLATFORM_DB_TESTS === '1' && Boolean(process.env.DATABASE_URL)
const integrationSuite = integrationEnabled ? describe : describe.skip

integrationSuite('Commercial hardening billing flow', () => {
    const database = getDatabase()
    const originalKey = process.env.PAYSTACK_SECRET_KEY
    process.env.PAYSTACK_SECRET_KEY = 'sk_test_billing'
    const app = createApiApp(database)
    let userId = ''
    let organizationId = ''
    let planId = ''

    beforeAll(async () => {
        const user = await database.user.create({
            data: { email: `billing-${randomUUID()}@example.test`, passwordHash: 'test-only' },
        })
        userId = user.id
        const organization = await database.organization.create({
            data: { name: 'Billing API Test', slug: `billing-api-${randomUUID()}` },
        })
        organizationId = organization.id
        const role = await database.role.create({ data: { organizationId, name: 'OWNER', isSystem: true } })
        await database.organizationMembership.create({
            data: { userId, organizationId, roleId: role.id, status: 'ACTIVE' },
        })
        const plan = await database.billingPlan.create({
            data: {
                key: `billing-test-${randomUUID()}`,
                name: 'Billing Test',
                monthlyPriceKobo: 15_000,
                trialDays: 14,
                limits: { maxMembers: 3 },
                entitlementKeys: ['core.platform'],
            },
        })
        planId = plan.id
        await database.organizationSubscription.create({
            data: { organizationId, planId, status: 'TRIALING', currentPeriodEnd: new Date(Date.now() + 86_400_000) },
        })
    })

    afterAll(async () => {
        await app.close()
        await database.organization.delete({ where: { id: organizationId } })
        await database.user.delete({ where: { id: userId } })
        if (originalKey === undefined) delete process.env.PAYSTACK_SECRET_KEY
        else process.env.PAYSTACK_SECRET_KEY = originalKey
        await database.$disconnect()
    })

    it('returns tenant billing state, persists onboarding, and verifies a Paystack payment', async () => {
        const headers = { 'x-user-id': userId, 'x-organization-id': organizationId }
        const billing = await app.inject({
            method: 'GET',
            url: `/api/v1/organizations/${organizationId}/billing`,
            headers,
        })
        expect(billing.statusCode).toBe(200)
        expect(JSON.parse(billing.body).snapshot.subscription.plan.key).toContain('billing-test-')
        const onboarding = await app.inject({
            method: 'PATCH',
            url: `/api/v1/organizations/${organizationId}/onboarding`,
            headers,
            payload: { completedSteps: ['connect-channel', 'test-pilot'] },
        })
        expect(onboarding.statusCode).toBe(200)
        expect(JSON.parse(onboarding.body).completedSteps).toEqual(['connect-channel', 'test-pilot'])

        const fetchMock = vi
            .spyOn(globalThis, 'fetch')
            .mockResolvedValueOnce(
                new Response(
                    JSON.stringify({
                        status: true,
                        data: {
                            authorization_url: 'https://checkout.paystack.com/test',
                            access_code: 'test-code',
                            reference: 'billing-test-reference',
                        },
                    }),
                    { status: 200 }
                )
            )
            .mockResolvedValueOnce(
                new Response(
                    JSON.stringify({
                        status: true,
                        data: { status: 'success', reference: 'billing-test-reference', amount: 15_000 },
                    }),
                    { status: 200 }
                )
            )
        try {
            const checkout = await app.inject({
                method: 'POST',
                url: `/api/v1/organizations/${organizationId}/billing/checkout`,
                headers,
                payload: {
                    planKey: JSON.parse(billing.body).snapshot.subscription.plan.key,
                    email: 'owner@example.com',
                },
            })
            expect(checkout.statusCode).toBe(200)
            const reference = JSON.parse(checkout.body).reference
            expect(reference).toBe('billing-test-reference')
            const verified = await app.inject({
                method: 'POST',
                url: `/api/v1/organizations/${organizationId}/billing/verify`,
                headers,
                payload: { reference },
            })
            expect(verified.statusCode).toBe(200)
            expect(JSON.parse(verified.body).paid).toBe(true)
            expect(
                (await database.organizationSubscription.findUniqueOrThrow({ where: { organizationId } })).status
            ).toBe('ACTIVE')
        } finally {
            fetchMock.mockRestore()
        }
    }, 120000)

    it('refuses checkout for a plan with no price and no provider code', async () => {
        const headers = { 'x-user-id': userId, 'x-organization-id': organizationId }
        const freePlan = await database.billingPlan.create({
            data: {
                key: `billing-free-${randomUUID()}`,
                name: 'Unpriced',
                monthlyPriceKobo: 0,
                trialDays: 14,
                limits: {},
                entitlementKeys: [],
            },
        })
        // The org must actually be subscribed to the unpriced plan, or checkout 404s on
        // the plan/subscription mismatch check before ever reaching the price check.
        await database.organizationSubscription.update({ where: { organizationId }, data: { planId: freePlan.id } })
        try {
            const checkout = await app.inject({
                method: 'POST',
                url: `/api/v1/organizations/${organizationId}/billing/checkout`,
                headers,
                payload: { planKey: freePlan.key, email: 'owner@example.com' },
            })
            expect(checkout.statusCode).toBe(400)
        } finally {
            await database.organizationSubscription.update({ where: { organizationId }, data: { planId } })
            await database.billingPlan.delete({ where: { id: freePlan.id } })
        }
    }, 120000)

    it('rejects a verify call whose paid amount does not match the transaction', async () => {
        const headers = { 'x-user-id': userId, 'x-organization-id': organizationId }
        const billing = await app.inject({
            method: 'GET',
            url: `/api/v1/organizations/${organizationId}/billing`,
            headers,
        })
        const planKey = JSON.parse(billing.body).snapshot.subscription.plan.key
        const fetchMock = vi
            .spyOn(globalThis, 'fetch')
            .mockResolvedValueOnce(
                new Response(
                    JSON.stringify({
                        status: true,
                        data: {
                            authorization_url: 'https://checkout.paystack.com/test',
                            access_code: 'x',
                            reference: 'mismatch-reference',
                        },
                    }),
                    { status: 200 }
                )
            )
            .mockResolvedValueOnce(
                new Response(
                    JSON.stringify({
                        status: true,
                        data: { status: 'success', reference: 'mismatch-reference', amount: 1 },
                    }),
                    { status: 200 }
                )
            )
        try {
            const checkout = await app.inject({
                method: 'POST',
                url: `/api/v1/organizations/${organizationId}/billing/checkout`,
                headers,
                payload: { planKey, email: 'owner@example.com' },
            })
            const reference = JSON.parse(checkout.body).reference
            const verified = await app.inject({
                method: 'POST',
                url: `/api/v1/organizations/${organizationId}/billing/verify`,
                headers,
                payload: { reference },
            })
            expect(verified.statusCode).toBe(400)
            // An earlier case in this suite already activated this subscription, and
            // rejecting a bad payment must not revoke access that was paid for. What
            // has to hold is that the mismatched payment itself is never banked.
            const transaction = await database.billingTransaction.findUniqueOrThrow({ where: { reference } })
            expect(transaction.status).not.toBe('SUCCESS')
            expect(transaction.paidAt).toBeNull()
        } finally {
            fetchMock.mockRestore()
        }
    }, 120000)

    it('denies billing access to a user outside the organization', async () => {
        const outsider = await database.user.create({
            data: { email: `billing-outsider-${randomUUID()}@example.test`, passwordHash: 'test-only' },
        })
        try {
            const denied = await app.inject({
                method: 'GET',
                url: `/api/v1/organizations/${organizationId}/billing`,
                headers: { 'x-user-id': outsider.id, 'x-organization-id': organizationId },
            })
            expect(denied.statusCode).toBe(403)
        } finally {
            await database.user.delete({ where: { id: outsider.id } })
        }
    }, 120000)
})
