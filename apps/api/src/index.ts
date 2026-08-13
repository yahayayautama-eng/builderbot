import { loadServerEnv } from '@platform/config'
import { getDatabase } from '@platform/database'
import { resolve } from 'node:path'
import { loadEnvFile } from 'node:process'

import { createApiApp } from './server'

loadEnvFile(resolve(__dirname, '../../../.env'))

async function start(): Promise<void> {
    const env = loadServerEnv()
    const database = getDatabase()
    const app = createApiApp(database)
    await app.listen({ host: '0.0.0.0', port: env.API_PORT })
    let shuttingDown = false
    const shutdown = async (): Promise<void> => {
        if (shuttingDown) return
        shuttingDown = true
        await app.close()
        await database.$disconnect()
    }
    process.once('SIGINT', () => { void shutdown() })
    process.once('SIGTERM', () => { void shutdown() })
}

start().catch((error: unknown) => {
    console.error(error)
    process.exitCode = 1
})
