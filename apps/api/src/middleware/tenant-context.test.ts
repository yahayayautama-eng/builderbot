import { assertOrganizationAccess, AuthorizationError } from '@platform/permissions'
import { describe, expect, it } from 'vitest'

import {
    getRouteCapability,
    resolveAuthenticatedUserId,
    resolveTenantContext,
    TenantContextError,
} from './tenant-context'

const userA = '00000000-0000-4000-8000-000000000001'
const orgA = '00000000-0000-4000-8000-000000000011'
const orgB = '00000000-0000-4000-8000-000000000022'

describe('tenant context', () => {
    it('maps only paid module routes to capability keys', () => {
        expect(getRouteCapability('/api/v1/organizations/:organizationId/helpdesk/tickets')).toBe('helpdesk')
        expect(getRouteCapability('/api/v1/organizations/:organizationId/entitlements')).toBeUndefined()
    })

    it('gates a route that ends at the capability segment', () => {
        expect(getRouteCapability('/api/v1/organizations/:organizationId/crm')).toBe('crm')
        expect(getRouteCapability('/api/v1/organizations/:organizationId/restaurant?page=2')).toBe('restaurant')
    })

    it('does not gate on a capability name embedded in a longer segment', () => {
        expect(getRouteCapability('/api/v1/organizations/:organizationId/crm-exports')).toBeUndefined()
        expect(getRouteCapability('/api/v1/organizations/:organizationId/helpdesk-legacy/tickets')).toBeUndefined()
    })

    it('allows an active member into its own organization', async () => {
        const context = await resolveTenantContext(
            { 'x-user-id': userA, 'x-organization-id': orgA },
            async (userId, organizationId) => ({
                id: '00000000-0000-4000-8000-000000000099',
                userId,
                organizationId,
                status: 'ACTIVE',
                role: { name: 'OWNER', permissions: [] },
            })
        )

        expect(context.organizationId).toBe(orgA)
    })

    it('denies a user when the requested organization has no membership', async () => {
        await expect(
            resolveTenantContext({ 'x-user-id': userA, 'x-organization-id': orgB }, async () => null)
        ).rejects.toMatchObject({ statusCode: 403 })
    })

    it('rejects missing or malformed tenant headers before any lookup', async () => {
        let lookupCalled = false
        await expect(
            resolveTenantContext({}, async () => {
                lookupCalled = true
                return null
            })
        ).rejects.toMatchObject({ statusCode: 401 })
        expect(lookupCalled).toBe(false)
    })

    it('blocks a tenant-scoped resource lookup for another organization', async () => {
        const context = {
            userId: userA,
            organizationId: orgA,
            roleName: 'OWNER',
            permissionKeys: [],
        }

        expect(() => assertOrganizationAccess(context, orgB)).toThrow(AuthorizationError)
    })

    it('rejects an invalid session token instead of trusting a user header', async () => {
        await expect(
            resolveAuthenticatedUserId({ authorization: 'Bearer invalid', 'x-user-id': userA }, async () => null)
        ).rejects.toMatchObject({ statusCode: 401 })
    })
})
