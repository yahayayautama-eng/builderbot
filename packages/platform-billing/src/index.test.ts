import { createHmac } from 'node:crypto'
import { describe, expect, it } from 'vitest'

import { verifyPaystackWebhook } from './index'

describe('Paystack billing security', () => {
    it('validates webhook signatures with constant-time comparison', () => {
        const rawBody = '{"event":"charge.success"}'
        const signature = createHmac('sha512', 'sk_test').update(rawBody).digest('hex')
        expect(verifyPaystackWebhook(rawBody, signature, 'sk_test')).toBe(true)
        expect(verifyPaystackWebhook(rawBody, `${signature}x`, 'sk_test')).toBe(false)
    })
})
