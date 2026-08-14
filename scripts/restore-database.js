/**
 * Restores a backup produced by scripts/backup-database.js.
 *
 * Destructive: --clean drops and recreates every object it restores. Point RESTORE_URL
 * at a scratch database first and verify there before ever aiming this at production.
 *
 * Usage:
 *   RESTORE_URL=postgresql://... node scripts/restore-database.js backups/nuvrenta-....dump
 */
const { spawnSync } = require('node:child_process')
const { existsSync, readFileSync } = require('node:fs')
const { resolve } = require('node:path')

const restoreUrl = process.env.RESTORE_URL
const dumpArgument = process.argv[2]

if (!restoreUrl || !dumpArgument) {
    console.error('Usage: RESTORE_URL=postgresql://... node scripts/restore-database.js <path-to-dump>')
    console.error('RESTORE_URL is deliberately separate from DATABASE_URL so a restore cannot')
    console.error('target production just because that variable happened to be exported.')
    process.exit(1)
}

const dumpPath = resolve(dumpArgument)
if (!existsSync(dumpPath)) {
    console.error(`No dump found at ${dumpPath}`)
    process.exit(1)
}

if (process.env.RESTORE_CONFIRM !== 'yes') {
    console.error(`This will DROP and recreate objects in:\n  ${restoreUrl.replace(/:[^:@/]+@/, ':****@')}`)
    console.error('Re-run with RESTORE_CONFIRM=yes once you are certain that is the correct target.')
    process.exit(1)
}

const image = process.env.BACKUP_POSTGRES_IMAGE ?? 'postgres:17-alpine'

const result = spawnSync(
    'docker',
    [
        'run',
        '--rm',
        '--network',
        'host',
        '-i',
        image,
        'pg_restore',
        '--clean',
        '--if-exists',
        '--no-owner',
        '--no-privileges',
        '--dbname',
        restoreUrl,
    ],
    { input: readFileSync(dumpPath), stdio: ['pipe', 'inherit', 'inherit'], maxBuffer: 1024 * 1024 * 1024 }
)

if (result.error) {
    console.error(`Could not run docker: ${result.error.message}`)
    process.exit(1)
}

process.exitCode = result.status ?? 1
if (result.status === 0)
    console.log('Restore finished. Run the health check and a cross-tenant denial test before trusting it.')
