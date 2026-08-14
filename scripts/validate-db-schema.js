const { spawnSync } = require('node:child_process')
const { resolve } = require('node:path')

const result = spawnSync(
    process.execPath,
    [
        resolve('packages/platform-database/node_modules/prisma/build/index.js'),
        'validate',
        '--schema',
        resolve('packages/platform-database/prisma/schema.prisma'),
    ],
    {
        env: {
            ...process.env,
            DATABASE_URL: process.env.DATABASE_URL ?? 'postgresql://schema:validation@localhost:5432/schema',
        },
        stdio: 'inherit',
    }
)

process.exitCode = result.status ?? 1
