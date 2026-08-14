import { afterAll, describe, expect, it } from 'vitest'

import { allowRateLimit, closeRedis } from './index'

// Real Redis, not the NODE_ENV=test in-memory bucket — proves the actual incr/expire path
// and the fail-open vs fail-closed behavior this module promises.
const integrationEnabled = process.env.RUN_PLATFORM_DB_TESTS === '1'

describe.skipIf(!integrationEnabled)('allowRateLimit against real redis', () => {
    afterAll(async () => {
        await closeRedis()
    })

    it('allows requests under the limit and blocks over it', async () => {
        const key = `test:rate:${Date.now()}`
        expect(await allowRateLimit(key, 2, 60)).toBe(true)
        expect(await allowRateLimit(key, 2, 60)).toBe(true)
        expect(await allowRateLimit(key, 2, 60)).toBe(false)
    })

    it('fails open by default and fails closed when requested', async () => {
        const badKey = `test:rate:${Date.now()}`
        const originalEnv = process.env.REDIS_URL
        process.env.REDIS_URL = 'redis://127.0.0.1:1'
        await closeRedis()

        expect(await allowRateLimit(badKey, 1, 60)).toBe(true)
        expect(await allowRateLimit(badKey, 1, 60, true)).toBe(false)

        if (originalEnv === undefined) delete process.env.REDIS_URL
        else process.env.REDIS_URL = originalEnv
        await closeRedis()
    })
})
