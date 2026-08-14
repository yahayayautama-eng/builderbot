import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'

const scrypt = promisify(scryptCallback)
const KEY_LENGTH = 64
export const SESSION_COOKIE = 'platform_session'
export const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 30
export const RESET_TOKEN_TTL_MS = 1000 * 60 * 30

export async function hashPassword(password: string): Promise<string> {
    const salt = randomBytes(16).toString('hex')
    const derivedKey = (await scrypt(password, salt, KEY_LENGTH)) as Buffer
    return `scrypt:${salt}:${derivedKey.toString('hex')}`
}

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
    const [algorithm, salt, expectedHex] = storedHash.split(':')
    if (algorithm !== 'scrypt' || !salt || !expectedHex) return false

    const expected = Buffer.from(expectedHex, 'hex')
    const actual = (await scrypt(password, salt, expected.length)) as Buffer
    return expected.length === actual.length && timingSafeEqual(expected, actual)
}

/**
 * Constant-time string comparison for shared secrets presented in headers.
 * Hashes both sides first so the comparison length never varies with the input,
 * which keeps a mismatched length from leaking through timing.
 */
export function timingSafeEqualString(presented: string, expected: string): boolean {
    const presentedDigest = createHash('sha256').update(presented).digest()
    const expectedDigest = createHash('sha256').update(expected).digest()
    return timingSafeEqual(presentedDigest, expectedDigest)
}

export function createOpaqueToken(): string {
    return randomBytes(32).toString('base64url')
}

export function hashOpaqueToken(token: string): string {
    return createHash('sha256').update(token).digest('hex')
}
