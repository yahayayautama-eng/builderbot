import { ensureOrganizationBilling } from '@platform/billing'
import { getDatabase } from '@platform/database'
import { randomUUID } from 'node:crypto'
import { afterAll, describe, expect, it } from 'vitest'

import { createApiApp } from './server'

const integrationEnabled = process.env.RUN_PLATFORM_DB_TESTS === '1' && Boolean(process.env.DATABASE_URL)
const integrationSuite = integrationEnabled ? describe : describe.skip

integrationSuite('Restaurant Commerce tenant-safe ordering', () => {
    const database = getDatabase()
    const app = createApiApp(database)

    afterAll(async () => {
        await app.close()
        await database.$disconnect()
    })

    it('creates a stock-backed order, advances the kitchen queue, and blocks another tenant', async () => {
        const user = await database.user.create({
            data: { email: `restaurant-${randomUUID()}@example.test`, passwordHash: 'test-only' },
        })
        const organization = await database.organization.create({
            data: { name: 'Restaurant API Test', slug: `restaurant-api-${randomUUID()}` },
        })
        await ensureOrganizationBilling(database, organization.id)
        const otherOrganization = await database.organization.create({
            data: { name: 'Restaurant Other Test', slug: `restaurant-other-${randomUUID()}` },
        })
        await ensureOrganizationBilling(database, otherOrganization.id)
        const role = await database.role.create({
            data: { organizationId: organization.id, name: 'OWNER', isSystem: true },
        })
        await database.organizationMembership.create({
            data: { userId: user.id, organizationId: organization.id, roleId: role.id, status: 'ACTIVE' },
        })
        const headers = { 'x-user-id': user.id, 'x-organization-id': organization.id }
        try {
            const productResponse = await app.inject({
                method: 'POST',
                url: `/api/v1/organizations/${organization.id}/restaurant/products`,
                headers,
                payload: {
                    name: 'Jollof Rice',
                    priceKobo: 250_000,
                    modifierGroups: [{ name: 'Extras', options: [{ name: 'Chicken', priceKobo: 25_000 }] }],
                    initialStock: 3,
                },
            })
            expect(productResponse.statusCode).toBe(201)
            const product = JSON.parse(productResponse.body)
            const otherProduct = await database.restaurantProduct.create({
                data: {
                    organizationId: otherOrganization.id,
                    name: 'Other Rice',
                    slug: `other-rice-${randomUUID()}`,
                    priceKobo: 100_000,
                },
            })
            const orderResponse = await app.inject({
                method: 'POST',
                url: `/api/v1/organizations/${organization.id}/restaurant/orders`,
                headers,
                payload: {
                    paymentMethod: 'CASH',
                    idempotencyKey: `order-${randomUUID()}`,
                    items: [{ productId: product.id, quantity: 2 }],
                },
            })
            expect(orderResponse.statusCode).toBe(201)
            const order = JSON.parse(orderResponse.body)
            expect(order.status).toBe('CONFIRMED')
            expect(order.totalKobo).toBe(500_000)
            expect(
                (await database.restaurantInventoryItem.findUniqueOrThrow({ where: { productId: product.id } }))
                    .stockOnHand
            ).toBe(1)
            expect(
                (
                    await app.inject({
                        method: 'PATCH',
                        url: `/api/v1/organizations/${organization.id}/restaurant/orders/${order.id}/status`,
                        headers,
                        payload: { status: 'PREPARING' },
                    })
                ).statusCode
            ).toBe(200)
            const deliveryResponse = await app.inject({
                method: 'PATCH',
                url: `/api/v1/organizations/${organization.id}/restaurant/orders/${order.id}/delivery`,
                headers,
                payload: {
                    status: 'OUT_FOR_DELIVERY',
                    address: '12 Test Street',
                    provider: 'test-delivery',
                    trackingCode: 'TRACK-1',
                },
            })
            expect(deliveryResponse.statusCode).toBe(200)
            expect(JSON.parse(deliveryResponse.body).status).toBe('OUT_FOR_DELIVERY')
            expect(
                (
                    await app.inject({
                        method: 'POST',
                        url: `/api/v1/organizations/${organization.id}/restaurant/orders`,
                        headers,
                        payload: {
                            paymentMethod: 'CASH',
                            items: [
                                {
                                    productId: product.id,
                                    quantity: 1,
                                    modifiers: [{ group: 'Extras', option: 'Unavailable' }],
                                },
                            ],
                        },
                    })
                ).statusCode
            ).toBe(400)
            expect(
                (
                    await app.inject({
                        method: 'POST',
                        url: `/api/v1/organizations/${organization.id}/restaurant/orders`,
                        headers,
                        payload: {
                            paymentMethod: 'CASH',
                            discountCode: 'NOT_REAL',
                            items: [{ productId: product.id, quantity: 1 }],
                        },
                    })
                ).statusCode
            ).toBe(400)
            expect(
                (
                    await app.inject({
                        method: 'POST',
                        url: `/api/v1/organizations/${organization.id}/restaurant/orders`,
                        headers,
                        payload: { paymentMethod: 'CASH', items: [{ productId: otherProduct.id, quantity: 1 }] },
                    })
                ).statusCode
            ).toBe(404)

            const discountResponse = await app.inject({
                method: 'POST',
                url: `/api/v1/organizations/${organization.id}/restaurant/discounts`,
                headers,
                payload: { code: 'WELCOME10', type: 'PERCENTAGE', value: 10 },
            })
            expect(discountResponse.statusCode).toBe(201)
            const channel = await database.channelAccount.create({
                data: { organizationId: organization.id, provider: 'test', externalId: `channel-${randomUUID()}` },
            })
            const contact = await database.contact.create({
                data: { organizationId: organization.id, externalId: `contact-${randomUUID()}` },
            })
            const conversation = await database.conversation.create({
                data: {
                    organizationId: organization.id,
                    channelAccountId: channel.id,
                    contactId: contact.id,
                    externalId: `conversation-${randomUUID()}`,
                },
            })
            const otherChannel = await database.channelAccount.create({
                data: { organizationId: otherOrganization.id, provider: 'test', externalId: `channel-${randomUUID()}` },
            })
            const otherContact = await database.contact.create({
                data: { organizationId: otherOrganization.id, externalId: `contact-${randomUUID()}` },
            })
            const otherConversation = await database.conversation.create({
                data: {
                    organizationId: otherOrganization.id,
                    channelAccountId: otherChannel.id,
                    contactId: otherContact.id,
                    externalId: `conversation-${randomUUID()}`,
                },
            })
            expect(
                (
                    await app.inject({
                        method: 'POST',
                        url: `/api/v1/organizations/${organization.id}/restaurant/carts/${otherConversation.id}/items`,
                        headers,
                        payload: { productId: product.id, quantity: 1 },
                    })
                ).statusCode
            ).toBe(404)
            expect(
                (
                    await app.inject({
                        method: 'POST',
                        url: `/api/v1/organizations/${organization.id}/restaurant/carts/${conversation.id}/items`,
                        headers,
                        payload: {
                            productId: product.id,
                            quantity: 1,
                            modifiers: [{ group: 'Extras', option: 'Chicken' }],
                        },
                    })
                ).statusCode
            ).toBe(200)
            expect(
                (
                    await app.inject({
                        method: 'PATCH',
                        url: `/api/v1/organizations/${organization.id}/restaurant/carts/${conversation.id}`,
                        headers,
                        payload: { discountCode: 'WELCOME10' },
                    })
                ).statusCode
            ).toBe(200)
            const checkoutResponse = await app.inject({
                method: 'POST',
                url: `/api/v1/organizations/${organization.id}/restaurant/carts/${conversation.id}/checkout`,
                headers,
                payload: { paymentMethod: 'CASH', idempotencyKey: `cart-order-${randomUUID()}` },
            })
            expect(checkoutResponse.statusCode).toBe(200)
            expect(JSON.parse(checkoutResponse.body).totalKobo).toBe(247_500)
            expect(
                (
                    await app.inject({
                        method: 'POST',
                        url: `/api/v1/organizations/${organization.id}/restaurant/orders`,
                        headers,
                        payload: { paymentMethod: 'CASH', items: [{ productId: product.id, quantity: 1 }] },
                    })
                ).statusCode
            ).toBe(409)
        } finally {
            await database.organization.delete({ where: { id: otherOrganization.id } })
            await database.organization.delete({ where: { id: organization.id } })
            await database.user.delete({ where: { id: user.id } })
        }
    }, 120000)
})
