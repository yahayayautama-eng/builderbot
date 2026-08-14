/**
 * Takes a compressed logical backup of the platform database.
 *
 * Runs pg_dump inside a container so no local PostgreSQL client is required, which
 * matters because the usual operator machine here has Docker but not pg_dump.
 *
 * Railway's Postgres is only reachable on its private network, so from a laptop this
 * needs a temporary TCP proxy. See docs/commercial-operations.md for the full sequence.
 *
 * Usage:
 *   DATABASE_URL=postgresql://... node scripts/backup-database.js [outputDirectory]
 */
const { spawnSync } = require('node:child_process')
const { existsSync, mkdirSync, statSync } = require('node:fs')
const { resolve } = require('node:path')

const databaseUrl = process.env.DATABASE_URL
if (!databaseUrl) {
    console.error('Set DATABASE_URL to the database you want to back up.')
    process.exit(1)
}

if (/@(postgres|redis)\.railway\.internal/.test(databaseUrl)) {
    console.error(
        'DATABASE_URL points at a Railway private hostname, which does not resolve outside Railway.\n' +
            'Open a temporary proxy first:  railway tcp-proxy create --service Postgres --port 5432\n' +
            'then use the proxy host and port in DATABASE_URL, and delete the proxy afterwards.'
    )
    process.exit(1)
}

const outputDirectory = resolve(process.argv[2] ?? 'backups')
if (!existsSync(outputDirectory)) mkdirSync(outputDirectory, { recursive: true })

// Colons are not legal in Windows filenames, so keep the stamp filesystem-safe.
const stamp = new Date().toISOString().replace(/[:.]/g, '-')
const outputPath = resolve(outputDirectory, `nuvrenta-${stamp}.dump`)
if (existsSync(outputPath)) {
    console.error(`Refusing to overwrite an existing backup at ${outputPath}`)
    process.exit(1)
}

// The client major version must be >= the server's or pg_dump aborts.
const image = process.env.BACKUP_POSTGRES_IMAGE ?? 'postgres:17-alpine'
const dumpArguments = ['--format=custom', '--no-owner', '--no-privileges', '--compress=9', '--dbname', databaseUrl]

// Prefer a local client; fall back to a container so this works on a machine with
// Docker but no PostgreSQL tooling installed, which is the common case here.
const hasLocalPgDump = spawnSync('pg_dump', ['--version'], { stdio: 'ignore' }).status === 0
const spawnOptions = { stdio: ['ignore', 'pipe', 'inherit'], maxBuffer: 1024 * 1024 * 1024 }

console.log(`Backing up to ${outputPath} using ${hasLocalPgDump ? 'local pg_dump' : image} ...`)
const result = hasLocalPgDump
    ? spawnSync('pg_dump', dumpArguments, spawnOptions)
    : spawnSync('docker', ['run', '--rm', '--network', 'host', image, 'pg_dump', ...dumpArguments], spawnOptions)

if (result.error) {
    console.error(
        `Could not start ${hasLocalPgDump ? 'pg_dump' : 'docker'}: ${result.error.message}\n` +
            'Install the PostgreSQL client tools, or start Docker, and try again.'
    )
    process.exit(1)
}
if (result.status !== 0) {
    console.error(`pg_dump exited with status ${result.status}; no backup was written.`)
    process.exit(result.status ?? 1)
}

require('node:fs').writeFileSync(outputPath, result.stdout)

// A dump that restores to nothing is worse than no dump, because it looks like a backup.
const { size } = statSync(outputPath)
if (size < 1024) {
    console.error(`Backup is only ${size} bytes, which is too small to be a real dump. Treating this as a failure.`)
    process.exit(1)
}

console.log(`Wrote ${(size / 1024 / 1024).toFixed(2)} MB to ${outputPath}`)
console.log('Restore with:  node scripts/restore-database.js <path-to-dump>')
