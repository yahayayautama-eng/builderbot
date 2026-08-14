import { afterEach, describe, expect, it, vi } from 'vitest'

import { initializePaystackDeposit, verifyPaystackDeposit } from './index'

describe('Paystack deposit adapter', () => {
    afterEach(() => vi.restoreAllMocks())

    it('initializes a NGN subunit payment and verifies its reference', async () => {
        const fetchMock = vi.spyOn(globalThis, 'fetch')
            .mockResolvedValueOnce(new Response(JSON.stringify({ status: true, data: { authorization_url: 'https://checkout.paystack.com/demo', access_code: 'demo', reference: 'nuvrenta-demo' } }), { status: 200 }))
            .mockResolvedValueOnce(new Response(JSON.stringify({ status: true, data: { status: 'success', reference: 'nuvrenta-demo', amount: 150000 } }), { status: 200 }))
        await expect(initializePaystackDeposit({ secretKey: 'sk_test', baseUrl: 'https://api.paystack.co', amountKobo: 150000, email: 'customer@example.com', reference: 'nuvrenta-demo', metadata: { appointmentId: 'appointment-1' } })).resolves.toMatchObject({ authorizationUrl: 'https://checkout.paystack.com/demo', reference: 'nuvrenta-demo' })
        await expect(verifyPaystackDeposit({ secretKey: 'sk_test', baseUrl: 'https://api.paystack.co', reference: 'nuvrenta-demo' })).resolves.toEqual({ status: 'success', reference: 'nuvrenta-demo', amountKobo: 150000 })
        expect(fetchMock).toHaveBeenCalledTimes(2)
        expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({ method: 'POST' })
    })
})
