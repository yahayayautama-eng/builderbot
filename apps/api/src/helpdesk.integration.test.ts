import { ensureOrganizationBilling } from '@platform/billing'
import { getDatabase } from '@platform/database'
import { randomUUID } from 'node:crypto'
import { afterAll, describe, expect, it } from 'vitest'

import { createApiApp } from './server'

const integrationEnabled = process.env.RUN_PLATFORM_DB_TESTS === '1' && Boolean(process.env.DATABASE_URL)
const integrationSuite = integrationEnabled ? describe : describe.skip

integrationSuite('Helpdesk tenant-safe ticket flow', () => {
    const database = getDatabase()
    const app = createApiApp(database)

    afterAll(async () => {
        await app.close()
        await database.$disconnect()
    })

    it('creates, updates, comments, and blocks cross-tenant tickets', async () => {
        const user = await database.user.create({
            data: { email: `helpdesk-${randomUUID()}@example.test`, passwordHash: 'test-only' },
        })
        const organization = await database.organization.create({
            data: { name: 'Helpdesk Test', slug: `helpdesk-${randomUUID()}` },
        })
        await ensureOrganizationBilling(database, organization.id)
        const outsideOrganization = await database.organization.create({
            data: { name: 'Outside Helpdesk Test', slug: `outside-helpdesk-${randomUUID()}` },
        })
        await ensureOrganizationBilling(database, outsideOrganization.id)
        const role = await database.role.create({
            data: { organizationId: organization.id, name: 'OWNER', isSystem: true },
        })
        await database.organizationMembership.create({
            data: { userId: user.id, organizationId: organization.id, roleId: role.id, status: 'ACTIVE' },
        })
        const headers = { 'x-user-id': user.id, 'x-organization-id': organization.id }

        try {
            const departmentResponse = await app.inject({
                method: 'POST',
                url: `/api/v1/organizations/${organization.id}/helpdesk/departments`,
                headers,
                payload: { code: 'ICT', name: 'ICT' },
            })
            expect(departmentResponse.statusCode).toBe(201)
            const department = JSON.parse(departmentResponse.body)
            const categoryResponse = await app.inject({
                method: 'POST',
                url: `/api/v1/organizations/${organization.id}/helpdesk/categories`,
                headers,
                payload: { departmentId: department.id, name: 'Network' },
            })
            expect(categoryResponse.statusCode).toBe(201)
            const category = JSON.parse(categoryResponse.body)
            const slaResponse = await app.inject({
                method: 'PUT',
                url: `/api/v1/organizations/${organization.id}/helpdesk/sla-policies/HIGH`,
                headers,
                payload: { name: 'High priority', firstResponseMinutes: 30, resolutionMinutes: 480 },
            })
            expect(slaResponse.statusCode).toBe(200)
            const articleResponse = await app.inject({
                method: 'POST',
                url: `/api/v1/organizations/${organization.id}/helpdesk/knowledge/articles`,
                headers,
                payload: {
                    title: 'VPN troubleshooting',
                    content: 'Restart the VPN client, verify the gateway address, and retry the connection.',
                    departmentId: department.id,
                    categoryId: category.id,
                    isPublished: true,
                },
            })
            expect(articleResponse.statusCode).toBe(201)
            const article = JSON.parse(articleResponse.body)
            expect(await database.helpdeskKnowledgeChunk.count({ where: { articleId: article.id } })).toBe(1)
            const searchResponse = await app.inject({
                method: 'GET',
                url: `/api/v1/organizations/${organization.id}/helpdesk/knowledge/articles?query=VPN%20gateway%20unavailable`,
                headers,
            })
            expect(searchResponse.statusCode).toBe(200)
            expect(JSON.parse(searchResponse.body)).toMatchObject([
                {
                    title: 'VPN troubleshooting',
                    matchedTerms: ['vpn', 'gateway'],
                    citation: { source: 'helpdesk.knowledge_chunk', chunkIndex: 0 },
                },
            ])

            const createResponse = await app.inject({
                method: 'POST',
                url: `/api/v1/organizations/${organization.id}/helpdesk/tickets`,
                headers,
                payload: {
                    departmentId: department.id,
                    categoryId: category.id,
                    title: 'VPN is unavailable',
                    description: 'The office cannot connect to the VPN.',
                    priority: 'HIGH',
                },
            })
            expect(createResponse.statusCode).toBe(201)
            const ticket = JSON.parse(createResponse.body)
            expect(ticket.ticketNumber).toMatch(/^ICT-\d{4}-000001$/)
            expect(ticket.slaPolicy.priority).toBe('HIGH')
            expect(new Date(ticket.firstResponseDueAt).getTime()).toBeGreaterThan(Date.now())
            const metricsResponse = await app.inject({
                method: 'GET',
                url: `/api/v1/organizations/${organization.id}/helpdesk/metrics`,
                headers,
            })
            expect(metricsResponse.statusCode).toBe(200)
            expect(JSON.parse(metricsResponse.body)).toMatchObject({ total: 1, byPriority: { HIGH: 1 } })
            const reportResponse = await app.inject({
                method: 'GET',
                url: `/api/v1/organizations/${organization.id}/helpdesk/reports/tickets.csv`,
                headers,
            })
            expect(reportResponse.statusCode).toBe(200)
            expect(reportResponse.headers['content-type']).toContain('text/csv')
            expect(reportResponse.body).toContain('"ticketNumber","title","department"')
            expect(reportResponse.body).toContain(ticket.ticketNumber)

            const updateResponse = await app.inject({
                method: 'PATCH',
                url: `/api/v1/organizations/${organization.id}/helpdesk/tickets/${ticket.id}`,
                headers,
                payload: { status: 'IN_PROGRESS', reason: 'Agent accepted the ticket' },
            })
            expect(updateResponse.statusCode).toBe(200)
            expect(JSON.parse(updateResponse.body).status).toBe('IN_PROGRESS')
            const commentResponse = await app.inject({
                method: 'POST',
                url: `/api/v1/organizations/${organization.id}/helpdesk/tickets/${ticket.id}/comments`,
                headers,
                payload: { body: 'Investigating the VPN gateway.' },
            })
            expect(commentResponse.statusCode).toBe(201)

            const outsideResponse = await app.inject({
                method: 'GET',
                url: `/api/v1/organizations/${outsideOrganization.id}/helpdesk/tickets`,
                headers: { ...headers, 'x-organization-id': outsideOrganization.id },
            })
            expect(outsideResponse.statusCode).toBe(403)
        } finally {
            await database.organization.delete({ where: { id: outsideOrganization.id } })
            await database.organization.delete({ where: { id: organization.id } })
            await database.user.delete({ where: { id: user.id } })
        }
    }, 120000)
})
