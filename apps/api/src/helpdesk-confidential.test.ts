import { describe, expect, it } from 'vitest'

import type { TenantContext } from './middleware/tenant-context'
import { confidentialTicketScope } from './server'

function context(overrides: Partial<TenantContext> = {}): TenantContext {
    return {
        userId: 'user-1',
        organizationId: 'org-1',
        membershipId: 'membership-1',
        roleName: 'AGENT',
        permissionKeys: ['helpdesk.read'],
        ...overrides,
    }
}

describe('confidential ticket visibility', () => {
    it('restricts an ordinary agent to non-confidential, own, or assigned tickets', () => {
        expect(confidentialTicketScope(context())).toEqual({
            OR: [{ isConfidential: false }, { requesterUserId: 'user-1' }, { assignedAgentId: 'user-1' }],
        })
    })

    it('applies no restriction to a holder of helpdesk.confidential', () => {
        expect(
            confidentialTicketScope(context({ permissionKeys: ['helpdesk.read', 'helpdesk.confidential'] }))
        ).toEqual({})
    })

    it('applies no restriction to OWNER or ADMIN, who pass every permission check', () => {
        expect(confidentialTicketScope(context({ roleName: 'OWNER' }))).toEqual({})
        expect(confidentialTicketScope(context({ roleName: 'ADMIN' }))).toEqual({})
    })

    it('does not treat an unrelated helpdesk permission as access', () => {
        const scope = confidentialTicketScope(
            context({ permissionKeys: ['helpdesk.read', 'helpdesk.manage', 'helpdesk.configure'] })
        )
        expect(scope).not.toEqual({})
    })

    it('scopes to the requesting user, not a fixed id', () => {
        expect(confidentialTicketScope(context({ userId: 'user-2' }))).toEqual({
            OR: [{ isConfidential: false }, { requesterUserId: 'user-2' }, { assignedAgentId: 'user-2' }],
        })
    })
})
