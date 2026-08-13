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

export type { PrismaClient }
export * from '@prisma/client'
