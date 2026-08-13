import type { PrismaClient } from '@prisma/client'
import { describe, expect, it, vi } from 'vitest'

import { hasOrganizationCapability } from './index'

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
