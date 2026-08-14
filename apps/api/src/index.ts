import { captureError, flushObservability, initObservability, loadServerEnv } from '@platform/config'
import { getDatabase } from '@platform/database'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { loadEnvFile } from 'node:process'

import { createApiApp } from './server'

// Local convenience only. Hosted environments inject variables directly and have
// no .env file, and loadEnvFile throws when the file is missing.
const localEnvFile = resolve(__dirname, '../../../.env')
if (existsSync(localEnvFile)) loadEnvFile(localEnvFile)

async function start(): Promise<void> {
    const env = loadServerEnv()
    initObservability('api', env)
    const database = getDatabase()
    const app = createApiApp(database)
    // Hosts assign the port at runtime; API_PORT is the local default.
    await app.listen({ host: '0.0.0.0', port: Number(process.env.PORT) || env.API_PORT })
    let shuttingDown = false
    const shutdown = async (): Promise<void> => {
        if (shuttingDown) return
        shuttingDown = true
        await app.close()
        await database.$disconnect()
        await flushObservability()
    }
    process.once('SIGINT', () => {
        void shutdown()
    })
    process.once('SIGTERM', () => {
        void shutdown()
    })
}

start().catch(async (error: unknown) => {
    console.error(error)
    captureError(error, { service: 'api', phase: 'startup' })
    await flushObservability()
    process.exitCode = 1
})
