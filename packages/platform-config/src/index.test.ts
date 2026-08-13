import { describe, expect, it } from 'vitest'

import { loadServerEnv } from './index'

describe('loadServerEnv', () => {
    it('treats blank optional values as unset, so a copied .env.example still boots', () => {
        const env = loadServerEnv({
            SENTRY_DSN: '',
            TWILIO_ACCOUNT_SID: '',
            TWILIO_AUTH_TOKEN: '',
            CREDENTIALS_ENCRYPTION_KEY: '',
            SMTP_HOST: '',
            EMAIL_FROM: '',
            RELEASE_VERSION: '',
        })
        expect(env.SENTRY_DSN).toBeUndefined()
        expect(env.TWILIO_ACCOUNT_SID).toBeUndefined()
        expect(env.CREDENTIALS_ENCRYPTION_KEY).toBeUndefined()
    })

    it('applies defaults when nothing is provided', () => {
        const env = loadServerEnv({})
        expect(env.NODE_ENV).toBe('development')
        expect(env.API_PORT).toBe(4000)
        expect(env.META_API_VERSION).toBe('v21.0')
    })

    it('still rejects a value that is present but invalid', () => {
        expect(() => loadServerEnv({ SENTRY_DSN: 'not-a-url' })).toThrow()
        expect(() => loadServerEnv({ API_PORT: '70000' })).toThrow()
    })

    it('reads real values through unchanged', () => {
        const env = loadServerEnv({ TWILIO_ACCOUNT_SID: 'AC123', API_PORT: '8080' })
        expect(env.TWILIO_ACCOUNT_SID).toBe('AC123')
        expect(env.API_PORT).toBe(8080)
    })
})
