import { decryptSecret, encryptSecret, isProtected } from '@platform/providers'

import { getDatabase } from '../src/index'

// Run when CREDENTIALS_ENCRYPTION_KEY leaks or as scheduled rotation. Both keys must be
// set: OLD_CREDENTIALS_ENCRYPTION_KEY decrypts existing rows, CREDENTIALS_ENCRYPTION_KEY
// (the new key) re-encrypts them. Update the running services' env to the new key only
// after this completes, or writes in flight during rotation will use the old key.
async function main(): Promise<void> {
    const oldKey = process.env.OLD_CREDENTIALS_ENCRYPTION_KEY
    const newKey = process.env.CREDENTIALS_ENCRYPTION_KEY
    if (!oldKey || !newKey) throw new Error('Set both OLD_CREDENTIALS_ENCRYPTION_KEY and CREDENTIALS_ENCRYPTION_KEY')

    const database = getDatabase()
    const accounts = await database.channelAccount.findMany({ select: { id: true, credentials: true } })
    let rotated = 0
    for (const account of accounts) {
        if (!isProtected(account.credentials)) continue
        const plaintext = decryptSecret(account.credentials, oldKey)
        const envelope = encryptSecret(plaintext, newKey)
        await database.channelAccount.update({ where: { id: account.id }, data: { credentials: envelope } })
        rotated += 1
    }
    console.log(`Rotated ${rotated} of ${accounts.length} channel account credential(s).`)
    await database.$disconnect()
}

main().catch((error: unknown) => {
    console.error(error)
    process.exitCode = 1
})
