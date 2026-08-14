import { PrismaClient } from '@prisma/client'

let databaseClient: PrismaClient | undefined

export function getDatabase(): PrismaClient {
    databaseClient ??= new PrismaClient()
    return databaseClient
}

export async function hasOrganizationCapability(
    database: PrismaClient,
    organizationId: string,
    key: string,
    now = new Date()
): Promise<boolean> {
    const entitlement = await database.entitlement.findUnique({
        where: { organizationId_key: { organizationId, key } },
        select: { enabled: true, expiresAt: true },
    })
    if (!entitlement?.enabled || (entitlement.expiresAt && entitlement.expiresAt <= now)) return false

    const flags = await database.featureFlag.findMany({
        where: { key, OR: [{ organizationId }, { organizationId: null }] },
        select: { organizationId: true, enabled: true },
    })
    const flag =
        flags.find((candidate) => candidate.organizationId === organizationId) ??
        flags.find((candidate) => candidate.organizationId === null)
    return flag?.enabled !== false
}

/**
 * Memoizes capability lookups for the lifetime of one batch.
 *
 * Background sweeps read up to a few hundred rows that mostly belong to a handful of
 * organizations, and an uncached check costs two queries per row. Scope one cache to a
 * single sweep; do not hold it across sweeps, or an entitlement change stops taking effect.
 * Caching the promise rather than the result also collapses concurrent lookups.
 */
export function createCapabilityCache(
    database: PrismaClient,
    now = new Date()
): (organizationId: string, key: string) => Promise<boolean> {
    const pending = new Map<string, Promise<boolean>>()
    return (organizationId, key) => {
        const cacheKey = `${organizationId}:${key}`
        const existing = pending.get(cacheKey)
        if (existing) return existing
        const lookup = hasOrganizationCapability(database, organizationId, key, now)
        pending.set(cacheKey, lookup)
        return lookup
    }
}

export type { PrismaClient }
export * from '@prisma/client'
