import { randomUUID } from 'node:crypto'
import { afterAll, describe, expect, it } from 'vitest'

import { getDatabase } from './index'

const databaseTestsEnabled = process.env.RUN_PLATFORM_DB_TESTS === '1' && Boolean(process.env.DATABASE_URL)

const databaseSuite = databaseTestsEnabled ? describe : describe.skip

databaseSuite('PostgreSQL tenant isolation', () => {
    const database = getDatabase()

    afterAll(async () => {
        await database.$disconnect()
    })

    it('does not return organization B for a member of organization A', async () => {
        const suffix = randomUUID()
        const user = await database.user.create({ data: { email: `${suffix}@example.test`, passwordHash: 'integration-test' } })
        const organizationA = await database.organization.create({ data: { name: `A ${suffix}`, slug: `a-${suffix}` } })
        const organizationB = await database.organization.create({ data: { name: `B ${suffix}`, slug: `b-${suffix}` } })
        const role = await database.role.create({ data: { organizationId: organizationA.id, name: `OWNER-${suffix}` } })
        await database.organizationMembership.create({ data: { userId: user.id, organizationId: organizationA.id, roleId: role.id, status: 'ACTIVE' } })

        try {
            const crossTenantResult = await database.organization.findFirst({
                where: { id: organizationB.id, memberships: { some: { userId: user.id, status: 'ACTIVE' } } },
            })
            expect(crossTenantResult).toBeNull()
        } finally {
            await database.organization.deleteMany({ where: { id: { in: [organizationA.id, organizationB.id] } } })
            await database.user.delete({ where: { id: user.id } })
        }
    }, 30000)
})
