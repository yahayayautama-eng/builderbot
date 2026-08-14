import { describe, expect, it } from 'vitest'

import { ProviderConfigError, resolveMessagingProvider } from './resolve'
import {
    decryptSecret,
    encryptSecret,
    generateCredentialsKey,
    isEncryptedSecret,
    isProtected,
    SecretKeyError,
} from './secrets'

const key = generateCredentialsKey()
const otherKey = generateCredentialsKey()
const credentials = { accessToken: 'tenant-token', phoneNumberId: '109', wabaId: '555' }

describe('credential encryption', () => {
    it('round-trips a credential object', () => {
        const sealed = encryptSecret(credentials, key)
        expect(decryptSecret(sealed, key)).toEqual(credentials)
    })

    it('does not leave the secret readable in the stored envelope', () => {
        const sealed = encryptSecret(credentials, key)
        expect(JSON.stringify(sealed)).not.toContain('tenant-token')
        expect(isEncryptedSecret(sealed)).toBe(true)
        expect(isProtected(sealed)).toBe(true)
    })

    it('produces a different ciphertext each time, so equal secrets are not linkable', () => {
        expect(encryptSecret(credentials, key).ct).not.toBe(encryptSecret(credentials, key).ct)
    })

    it('rejects a wrong key', () => {
        expect(() => decryptSecret(encryptSecret(credentials, key), otherKey)).toThrow()
    })

    it('rejects a tampered ciphertext and a tampered tag', () => {
        const sealed = encryptSecret(credentials, key)
        const flipped = Buffer.from(sealed.ct, 'base64')
        flipped[0] ^= 0x01
        expect(() => decryptSecret({ ...sealed, ct: flipped.toString('base64') }, key)).toThrow()

        const badTag = Buffer.from(sealed.tag, 'base64')
        badTag[0] ^= 0x01
        expect(() => decryptSecret({ ...sealed, tag: badTag.toString('base64') }, key)).toThrow()
    })

    it('requires a correctly sized key', () => {
        expect(() => encryptSecret(credentials, undefined)).toThrow(SecretKeyError)
        expect(() => encryptSecret(credentials, Buffer.from('short').toString('base64'))).toThrow(SecretKeyError)
    })

    it('passes plaintext rows through unchanged for backward compatibility', () => {
        expect(decryptSecret(credentials, key)).toEqual(credentials)
        expect(decryptSecret(credentials, undefined)).toEqual(credentials)
        expect(isProtected(credentials)).toBe(false)
    })
})

describe('resolveMessagingProvider with encrypted credentials', () => {
    it('decrypts stored credentials transparently', () => {
        const account = {
            id: 'ca-1',
            provider: 'meta',
            externalId: '15550001111',
            credentials: encryptSecret(credentials, key),
        }
        expect(resolveMessagingProvider(account, { CREDENTIALS_ENCRYPTION_KEY: key }).name).toBe('meta')
    })

    it('fails closed when the key is missing rather than sending with no credentials', () => {
        const account = {
            id: 'ca-2',
            provider: 'meta',
            externalId: '15550001111',
            credentials: encryptSecret(credentials, key),
        }
        expect(() => resolveMessagingProvider(account, {})).toThrow(ProviderConfigError)
    })

    it('fails closed when the key is wrong', () => {
        const account = {
            id: 'ca-3',
            provider: 'meta',
            externalId: '15550001111',
            credentials: encryptSecret(credentials, key),
        }
        expect(() => resolveMessagingProvider(account, { CREDENTIALS_ENCRYPTION_KEY: otherKey })).toThrow(
            ProviderConfigError
        )
    })
})
