import { ensureOrganizationBilling } from '@platform/billing'
import { getDatabase } from '@platform/database'
import { randomUUID } from 'node:crypto'
import { afterAll, describe, expect, it } from 'vitest'

import { createApiApp } from './server'

const integrationEnabled = process.env.RUN_PLATFORM_DB_TESTS === '1' && Boolean(process.env.DATABASE_URL)
const integrationSuite = integrationEnabled ? describe : describe.skip

integrationSuite('CRM tenant-safe sales workflow', () => {
    const database = getDatabase()
    const app = createApiApp(database)

    afterAll(async () => {
        await app.close()
        await database.$disconnect()
    })

    it('creates a WhatsApp lead, moves its deal, and blocks another tenant', async () => {
        const user = await database.user.create({
            data: { email: `crm-${randomUUID()}@example.test`, passwordHash: 'test-only' },
        })
        const organization = await database.organization.create({
            data: { name: 'CRM API Test', slug: `crm-api-${randomUUID()}` },
        })
        await ensureOrganizationBilling(database, organization.id)
        const otherOrganization = await database.organization.create({
            data: { name: 'CRM Other Test', slug: `crm-other-${randomUUID()}` },
        })
        await ensureOrganizationBilling(database, otherOrganization.id)
        const role = await database.role.create({
            data: { organizationId: organization.id, name: 'OWNER', isSystem: true },
        })
        await database.organizationMembership.create({
            data: { userId: user.id, organizationId: organization.id, roleId: role.id, status: 'ACTIVE' },
        })
        const contact = await database.contact.create({
            data: { organizationId: organization.id, externalId: `whatsapp-${randomUUID()}`, name: 'Ada' },
        })
        const otherContact = await database.contact.create({
            data: { organizationId: otherOrganization.id, externalId: `whatsapp-${randomUUID()}` },
        })
        const headers = { 'x-user-id': user.id, 'x-organization-id': organization.id }
        try {
            const pipelineResponse = await app.inject({
                method: 'POST',
                url: `/api/v1/organizations/${organization.id}/crm/pipelines`,
                headers,
                payload: { name: 'Sales' },
            })
            expect(pipelineResponse.statusCode).toBe(201)
            const pipeline = JSON.parse(pipelineResponse.body)
            const leadResponse = await app.inject({
                method: 'POST',
                url: `/api/v1/organizations/${organization.id}/crm/leads`,
                headers,
                payload: { contactId: contact.id, source: 'WHATSAPP' },
            })
            expect(leadResponse.statusCode).toBe(201)
            const lead = JSON.parse(leadResponse.body)
            const dealResponse = await app.inject({
                method: 'POST',
                url: `/api/v1/organizations/${organization.id}/crm/leads/${lead.id}/deals`,
                headers,
                payload: {
                    pipelineId: pipeline.id,
                    stageId: pipeline.stages[0].id,
                    title: 'Ada subscription',
                    valueKobo: 25_000,
                },
            })
            expect(dealResponse.statusCode).toBe(201)
            const deal = JSON.parse(dealResponse.body)
            const moveResponse = await app.inject({
                method: 'PATCH',
                url: `/api/v1/organizations/${organization.id}/crm/deals/${deal.id}`,
                headers,
                payload: { stageId: pipeline.stages[1].id },
            })
            expect(moveResponse.statusCode).toBe(200)
            expect(JSON.parse(moveResponse.body).stage.id).toBe(pipeline.stages[1].id)
            expect(
                (
                    await app.inject({
                        method: 'GET',
                        url: `/api/v1/organizations/${organization.id}/crm/reports`,
                        headers,
                    })
                ).statusCode
            ).toBe(200)
            const otherLead = await database.crmLead.create({
                data: { organizationId: otherOrganization.id, contactId: otherContact.id, source: 'WHATSAPP' },
            })
            const forbidden = await app.inject({
                method: 'GET',
                url: `/api/v1/organizations/${organization.id}/crm/leads/${otherLead.id}`,
                headers,
            })
            expect(forbidden.statusCode).toBe(404)
        } finally {
            await database.organization.delete({ where: { id: otherOrganization.id } })
            await database.organization.delete({ where: { id: organization.id } })
            await database.user.delete({ where: { id: user.id } })
        }
    }, 120000)
})
