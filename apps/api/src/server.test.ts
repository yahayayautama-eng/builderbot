import type { PrismaClient } from '@platform/database'
import { validateTwilioSignature } from '@platform/providers'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { createApiApp } from './server'

describe('Twilio webhook security', () => {
    it('rejects unsigned webhook requests', () => {
        expect(validateTwilioSignature('test-token', undefined, 'https://example.test/webhooks/twilio', {})).toBe(false)
    })
})

describe('API operational security', () => {
    afterEach(() => vi.unstubAllEnvs())

    it('exposes liveness and readiness separately with security headers', async () => {
        vi.stubEnv('NODE_ENV', 'test')
        const database = { $queryRaw: vi.fn().mockResolvedValue([{ ok: 1 }]) } as unknown as PrismaClient
        const app = createApiApp(database)
        const health = await app.inject({ method: 'GET', url: '/health' })
        const ready = await app.inject({ method: 'GET', url: '/ready' })

        expect(health.statusCode).toBe(200)
        expect(health.headers['x-content-type-options']).toBe('nosniff')
        expect(health.headers['x-frame-options']).toBe('DENY')
        expect(ready.statusCode).toBe(200)
        expect(JSON.parse(ready.body)).toEqual({ status: 'ready', checks: { database: 'ok', queue: 'disabled' } })
        await app.close()
    })

    it('refuses to provision users unless a bootstrap token is configured and presented', async () => {
        vi.stubEnv('NODE_ENV', 'test')
        vi.stubEnv('PLATFORM_BOOTSTRAP_TOKEN', '')
        const create = vi.fn()
        const database = { user: { create } } as unknown as PrismaClient

        const disabled = createApiApp(database)
        const withoutToken = await disabled.inject({
            method: 'POST',
            url: '/api/v1/users',
            payload: { email: 'intruder@example.test', password: 'correct horse battery staple' },
        })
        expect(withoutToken.statusCode).toBe(403)
        await disabled.close()

        vi.stubEnv('PLATFORM_BOOTSTRAP_TOKEN', 'bootstrap-token-for-this-unit-test')
        const enabled = createApiApp(database)
        const wrongToken = await enabled.inject({
            method: 'POST',
            url: '/api/v1/users',
            headers: { 'x-bootstrap-token': 'not-the-configured-token-value' },
            payload: { email: 'intruder@example.test', password: 'correct horse battery staple' },
        })
        expect(wrongToken.statusCode).toBe(403)
        await enabled.close()

        // The handler must never reach the database on a rejected request.
        expect(create).not.toHaveBeenCalled()
    })

    it('returns not ready when the database health check fails', async () => {
        vi.stubEnv('NODE_ENV', 'test')
        const database = {
            $queryRaw: vi.fn().mockRejectedValue(new Error('database unavailable')),
        } as unknown as PrismaClient
        const app = createApiApp(database)
        const response = await app.inject({ method: 'GET', url: '/ready' })

        expect(response.statusCode).toBe(503)
        expect(JSON.parse(response.body).status).toBe('not_ready')
        await app.close()
    })
})
