import { createHmac } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'

import { TwilioProvider, validateTwilioSignature } from './index'

describe('TwilioProvider', () => {
    it('normalizes a Twilio WhatsApp webhook', () => {
        const provider = new TwilioProvider({ accountSid: 'AC123', authToken: 'token', from: 'whatsapp:+14155238886' })
        expect(provider.parseInbound({ MessageSid: 'SM123', From: 'whatsapp:+2348000000000', To: 'whatsapp:+14155238886', Body: 'Hello Nuvrenta', ProfileName: 'Test User' })).toMatchObject([{
            provider: 'twilio',
            externalMessageId: 'SM123',
            accountExternalId: '+14155238886',
            conversationExternalId: '+2348000000000',
            senderExternalId: '+2348000000000',
            senderName: 'Test User',
            content: { type: 'text', text: 'Hello Nuvrenta' },
        }])
    })

    it('parses a Twilio delivery status callback', () => {
        const provider = new TwilioProvider({ accountSid: 'AC123', authToken: 'token', from: 'whatsapp:+14155238886' })
        expect(provider.parseStatus({ MessageSid: 'SM123', MessageStatus: 'delivered', To: 'whatsapp:+14155238886' })).toEqual({ externalMessageId: 'SM123', accountExternalId: '+14155238886', status: 'delivered', errorCode: undefined, errorMessage: undefined })
    })

    it('validates Twilio signatures', () => {
        const url = 'https://example.test/webhooks/twilio'
        const payload = { Body: 'Hello', From: 'whatsapp:+2348000000000' }
        const data = `${url}BodyHelloFromwhatsapp:+2348000000000`
        const signature = createHmac('sha1', 'token').update(data).digest('base64')
        expect(validateTwilioSignature('token', signature, url, payload)).toBe(true)
        expect(validateTwilioSignature('token', 'invalid', url, payload)).toBe(false)
    })

    it('sends a WhatsApp message through Twilio REST', async () => {
        const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ sid: 'SM123' }), { status: 200 }))
        vi.stubGlobal('fetch', fetchMock)
        const provider = new TwilioProvider({ accountSid: 'AC123', authToken: 'token', from: 'whatsapp:+14155238886', statusCallbackUrl: 'https://example.test/webhooks/twilio' })
        await expect(provider.sendText({ accountExternalId: 'whatsapp:+14155238886', recipientExternalId: '+2348000000000', text: 'Hello' })).resolves.toEqual({ externalMessageId: 'SM123' })
        expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining('/Messages.json'), expect.objectContaining({ method: 'POST' }))
        expect((fetchMock.mock.calls[0]?.[1] as RequestInit).body?.toString()).toContain('StatusCallback=https%3A%2F%2Fexample.test%2Fwebhooks%2Ftwilio')
    })

    it('sends an approved WhatsApp template through Twilio Content API', async () => {
        const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ sid: 'SM124' }), { status: 200 }))
        vi.stubGlobal('fetch', fetchMock)
        const provider = new TwilioProvider({ accountSid: 'AC123', authToken: 'token', from: 'whatsapp:+14155238886' })
        await expect(provider.sendTemplate({ accountExternalId: '+14155238886', recipientExternalId: '+2348000000000', template: { contentSid: 'HX123', name: 'ticket_update', language: 'en' }, variables: { '1': 'Ada' } })).resolves.toEqual({ externalMessageId: 'SM124' })
        expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({ method: 'POST', body: expect.any(URLSearchParams) })
        expect((fetchMock.mock.calls[0]?.[1] as RequestInit).body?.toString()).toContain('ContentSid=HX123')
    })

    it('fetches WhatsApp template approval status', async () => {
        const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ whatsapp: { status: 'approved', rejection_reason: '', category: 'UTILITY' } }), { status: 200 }))
        vi.stubGlobal('fetch', fetchMock)
        const provider = new TwilioProvider({ accountSid: 'AC123', authToken: 'token', from: 'whatsapp:+14155238886' })
        await expect(provider.fetchTemplateApproval({ contentSid: 'HX123', name: 'ticket_update', language: 'en' })).resolves.toEqual({ status: 'approved', rejectionReason: undefined, category: 'UTILITY' })
        expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining('/v1/Content/HX123/ApprovalRequests'), expect.objectContaining({ headers: expect.any(Object) }))
    })

    it('submits a WhatsApp template for approval', async () => {
        const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ status: 'received', rejection_reason: '' }), { status: 200 }))
        vi.stubGlobal('fetch', fetchMock)
        const provider = new TwilioProvider({ accountSid: 'AC123', authToken: 'token', from: 'whatsapp:+14155238886' })
        await expect(provider.submitTemplateApproval({ contentSid: 'HX123', name: 'ticket_update', language: 'en' }, 'UTILITY')).resolves.toEqual({ status: 'received', rejectionReason: undefined })
        expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({ method: 'POST', headers: expect.objectContaining({ 'content-type': 'application/json' }), body: JSON.stringify({ name: 'ticket_update', category: 'UTILITY' }) })
    })
})
