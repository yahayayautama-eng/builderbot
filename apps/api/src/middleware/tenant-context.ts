import { hashOpaqueToken, SESSION_COOKIE } from '@platform/auth'
import { hasOrganizationCapability, type PrismaClient } from '@platform/database'
import type { FastifyReply, FastifyRequest, preHandlerHookHandler } from 'fastify'
import { z } from 'zod'

export type TenantHeaders = Record<string, string | string[] | undefined>

export type TenantContext = {
    userId: string
    organizationId: string
    membershipId: string
    roleName: string
    permissionKeys: string[]
}

const CAPABILITY_SEGMENTS = ['helpdesk', 'crm', 'receptionist', 'restaurant'] as const

/**
 * Matches on whole path segments rather than a substring, so a route that ends at the
 * capability (".../crm") is gated just like one that nests under it (".../crm/leads").
 * Substring matching silently skipped the former and left it ungated.
 */
export function getRouteCapability(routeUrl: string): string | undefined {
    const segments = routeUrl.split('?')[0].split('/')
    return CAPABILITY_SEGMENTS.find((capability) => segments.includes(capability))
}

export class TenantContextError extends Error {
    public constructor(
        public readonly statusCode: 400 | 401 | 403 | 404 | 429 | 503,
        message: string
    ) {
        super(message)
        this.name = 'TenantContextError'
    }
}

export function getSessionToken(headers: TenantHeaders): string | undefined {
    const cookie = getHeaderValue(headers, 'cookie')
    const cookieToken = cookie
        ?.split(';')
        .map((part) => part.trim())
        .find((part) => part.startsWith(`${SESSION_COOKIE}=`))
        ?.slice(SESSION_COOKIE.length + 1)
    if (cookieToken) return cookieToken
    const authorization = getHeaderValue(headers, 'authorization')
    return authorization?.startsWith('Bearer ') ? authorization.slice(7) : undefined
}

export async function resolveAuthenticatedUserId(
    headers: TenantHeaders,
    findSession: (tokenHash: string) => Promise<{ userId: string } | null>
): Promise<string> {
    const token = getSessionToken(headers)
    if (token) {
        const session = await findSession(hashOpaqueToken(token))
        if (!session) throw new TenantContextError(401, 'The session is invalid or expired')
        return session.userId
    }
    if (process.env.NODE_ENV === 'test') {
        const userId = z.string().uuid().safeParse(getHeaderValue(headers, 'x-user-id'))
        if (userId.success) return userId.data
    }
    throw new TenantContextError(401, 'A valid session is required')
}

export function getHeaderValue(headers: TenantHeaders, key: string): string | undefined {
    const value = headers[key]
    return Array.isArray(value) ? value[0] : value
}

export async function resolveTenantContext(
    headers: TenantHeaders,
    findMembership: (
        userId: string,
        organizationId: string
    ) => Promise<{
        id: string
        userId: string
        organizationId: string
        status: string
        role: { name: string; permissions: { permission: { key: string } }[] }
    } | null>
): Promise<TenantContext> {
    const userId = z.string().uuid().safeParse(getHeaderValue(headers, 'x-user-id'))
    const organizationId = z.string().uuid().safeParse(getHeaderValue(headers, 'x-organization-id'))

    if (!userId.success || !organizationId.success) {
        throw new TenantContextError(401, 'A valid x-user-id and x-organization-id are required')
    }

    const membership = await findMembership(userId.data, organizationId.data)
    if (!membership || membership.status !== 'ACTIVE') {
        throw new TenantContextError(403, 'Active organization membership is required')
    }

    return {
        userId: userId.data,
        organizationId: organizationId.data,
        membershipId: membership.id,
        roleName: membership.role.name,
        permissionKeys: membership.role.permissions.map(({ permission }) => permission.key),
    }
}

declare module 'fastify' {
    interface FastifyRequest {
        tenantContext?: TenantContext
        authUserId?: string
    }
}

export function createAuthenticatedUserMiddleware(database: PrismaClient): preHandlerHookHandler {
    return async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
        try {
            request.authUserId = await resolveAuthenticatedUserId(request.headers, async (tokenHash) =>
                database.session.findFirst({
                    where: { tokenHash, revokedAt: null, expiresAt: { gt: new Date() } },
                    select: { userId: true },
                })
            )
        } catch (error) {
            if (error instanceof TenantContextError) {
                await reply.code(error.statusCode).send({ error: error.message })
                return
            }
            throw error
        }
    }
}

export function createTenantContextMiddleware(database: PrismaClient): preHandlerHookHandler {
    return async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
        try {
            const userId = await resolveAuthenticatedUserId(request.headers, async (tokenHash) =>
                database.session.findFirst({
                    where: { tokenHash, revokedAt: null, expiresAt: { gt: new Date() } },
                    select: { userId: true },
                })
            )
            const headers = { ...request.headers, 'x-user-id': userId }
            const tenantContext = await resolveTenantContext(headers, async (authenticatedUserId, organizationId) =>
                database.organizationMembership.findUnique({
                    where: { userId_organizationId: { userId: authenticatedUserId, organizationId } },
                    select: {
                        id: true,
                        userId: true,
                        organizationId: true,
                        status: true,
                        role: {
                            select: {
                                name: true,
                                permissions: { select: { permission: { select: { key: true } } } },
                            },
                        },
                    },
                })
            )
            request.tenantContext = tenantContext
            const capability = getRouteCapability(request.routeOptions.url ?? request.url)
            if (capability && !(await hasOrganizationCapability(database, tenantContext.organizationId, capability))) {
                throw new TenantContextError(403, `Capability is not enabled: ${capability}`)
            }
        } catch (error) {
            if (error instanceof TenantContextError) {
                await reply.code(error.statusCode).send({ error: error.message })
                return
            }
            throw error
        }
    }
}
