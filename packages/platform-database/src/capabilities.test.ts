import type { PrismaClient } from '@prisma/client'
import { describe, expect, it, vi } from 'vitest'

import { createCapabilityCache, hasOrganizationCapability } from './index'

describe('organization capabilities', () => {
    it('requires this tenant entitlement before applying its feature flag', async () => {
        const database = {
            entitlement: { findUnique: vi.fn().mockResolvedValue(null) },
            featureFlag: { findMany: vi.fn() },
        } as unknown as PrismaClient

        await expect(hasOrganizationCapability(database, 'org-b', 'helpdesk')).resolves.toBe(false)
        expect(database.entitlement.findUnique).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { organizationId_key: { organizationId: 'org-b', key: 'helpdesk' } },
            })
        )
        expect(database.featureFlag.findMany).not.toHaveBeenCalled()
    })

    it('lets an organization flag withhold an active entitlement', async () => {
        const database = {
            entitlement: { findUnique: vi.fn().mockResolvedValue({ enabled: true, expiresAt: null }) },
            featureFlag: {
                findMany: vi.fn().mockResolvedValue([
                    { organizationId: null, enabled: true },
                    { organizationId: 'org-a', enabled: false },
                ]),
            },
        } as unknown as PrismaClient

        await expect(hasOrganizationCapability(database, 'org-a', 'restaurant')).resolves.toBe(false)
    })
})

describe('capability cache', () => {
    it('reuses one lookup for repeated organization and key pairs in a sweep', async () => {
        const findUnique = vi.fn().mockResolvedValue({ enabled: true, expiresAt: null })
        const findMany = vi.fn().mockResolvedValue([])
        const database = {
            entitlement: { findUnique },
            featureFlag: { findMany },
        } as unknown as PrismaClient

        const capability = createCapabilityCache(database)
        const results = await Promise.all([
            capability('org-a', 'helpdesk'),
            capability('org-a', 'helpdesk'),
            capability('org-a', 'helpdesk'),
            capability('org-b', 'helpdesk'),
        ])

        expect(results).toEqual([true, true, true, true])
        // Two distinct organizations, so two lookups, not one per caller.
        expect(findUnique).toHaveBeenCalledTimes(2)
        expect(findMany).toHaveBeenCalledTimes(2)
    })
})
