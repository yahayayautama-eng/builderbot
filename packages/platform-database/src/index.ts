import { PrismaClient } from '@prisma/client'

let databaseClient: PrismaClient | undefined

export function getDatabase(): PrismaClient {
    databaseClient ??= new PrismaClient()
    return databaseClient
}

export type { PrismaClient }
export * from '@prisma/client'
