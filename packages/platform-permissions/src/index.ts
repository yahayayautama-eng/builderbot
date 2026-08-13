import type { OrganizationId, PermissionKey, RoleName } from '@platform/shared-types'

export type AccessContext = {
    userId: string
    organizationId: OrganizationId
    roleName: RoleName | string
    permissionKeys: readonly PermissionKey[]
}

export class AuthorizationError extends Error {
    public readonly statusCode = 403

    public constructor(message: string) {
        super(message)
        this.name = 'AuthorizationError'
    }
}

export function assertOrganizationAccess(context: AccessContext, organizationId: OrganizationId): void {
    if (context.organizationId !== organizationId) {
        throw new AuthorizationError('The requested organization is outside the current tenant context')
    }
}

export function can(context: AccessContext, permission: PermissionKey): boolean {
    return context.roleName === 'OWNER' || context.roleName === 'ADMIN' || context.permissionKeys.includes(permission)
}

export function assertPermission(context: AccessContext, permission: PermissionKey): void {
    if (!can(context, permission)) throw new AuthorizationError(`Missing permission: ${permission}`)
}
