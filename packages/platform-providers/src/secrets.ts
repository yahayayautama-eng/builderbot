import { createCipheriv, createDecipheriv, randomBytes, timingSafeEqual } from 'node:crypto'

import { asRecord, stringValue } from './internal'

const ENVELOPE_VERSION = 1
const ALGORITHM = 'aes-256-gcm'
const IV_BYTES = 12
const KEY_BYTES = 32

/** Encrypted-at-rest envelope stored in `ChannelAccount.credentials`. */
export type EncryptedSecret = {
    v: number
    iv: string
    tag: string
    ct: string
}

export class SecretKeyError extends Error {
    public constructor(message: string) {
        super(message)
        this.name = 'SecretKeyError'
    }
}

export function isEncryptedSecret(value: unknown): value is EncryptedSecret {
    const record = asRecord(value)
    return Boolean(
        record &&
        record.v === ENVELOPE_VERSION &&
        stringValue(record.iv) &&
        stringValue(record.tag) &&
        stringValue(record.ct)
    )
}

/** Generates a key suitable for CREDENTIALS_ENCRYPTION_KEY. */
export function generateCredentialsKey(): string {
    return randomBytes(KEY_BYTES).toString('base64')
}

function parseKey(key: string | undefined): Buffer {
    if (!key) throw new SecretKeyError('CREDENTIALS_ENCRYPTION_KEY is not configured')
    const parsed = Buffer.from(key, 'base64')
    if (parsed.length !== KEY_BYTES)
        throw new SecretKeyError(`CREDENTIALS_ENCRYPTION_KEY must be ${KEY_BYTES} base64-encoded bytes`)
    return parsed
}

export function encryptSecret(value: unknown, key: string | undefined): EncryptedSecret {
    const parsedKey = parseKey(key)
    const iv = randomBytes(IV_BYTES)
    const cipher = createCipheriv(ALGORITHM, parsedKey, iv)
    const ciphertext = Buffer.concat([cipher.update(JSON.stringify(value ?? null), 'utf8'), cipher.final()])
    return {
        v: ENVELOPE_VERSION,
        iv: iv.toString('base64'),
        tag: cipher.getAuthTag().toString('base64'),
        ct: ciphertext.toString('base64'),
    }
}

/**
 * Decrypts an envelope. Values that are not envelopes pass through unchanged so
 * rows written before encryption keep working; writes always produce envelopes.
 */
export function decryptSecret(value: unknown, key: string | undefined): unknown {
    if (!isEncryptedSecret(value)) return value
    const parsedKey = parseKey(key)
    const decipher = createDecipheriv(ALGORITHM, parsedKey, Buffer.from(value.iv, 'base64'))
    decipher.setAuthTag(Buffer.from(value.tag, 'base64'))
    // GCM verifies the tag on final(); a tampered ciphertext throws here.
    const plaintext = Buffer.concat([decipher.update(Buffer.from(value.ct, 'base64')), decipher.final()])
    return JSON.parse(plaintext.toString('utf8'))
}

/** True when the stored value is already protected at rest. */
export function isProtected(value: unknown): boolean {
    return isEncryptedSecret(value)
}

/** Constant-time comparison helper for callers verifying key material. */
export function keysMatch(left: string, right: string): boolean {
    const a = Buffer.from(left)
    const b = Buffer.from(right)
    return a.length === b.length && timingSafeEqual(a, b)
}
