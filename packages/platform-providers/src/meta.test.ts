import { createHmac } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { MetaProvider, metaWabaIds, verifyMetaSignature } from './meta'
import { ProviderConfigError, resolveMessagingProvider } from './resolve'

const config = { accessToken: 'tenant-token', phoneNumberId: '109', wabaId: '555' }

function inboundPayload(): unknown {
    return {
        entry: [{
            id: '555',
            changes: [{
                value: {
                    metadata: { display_phone_number: '15550001111', phone_number_id: '109' },
                    contacts: [{ profile: { name: 'Ada' }, wa_id: '2348000000000' }],
                    messages: [{ id: 'wamid.1', from: '2348000000000', timestamp: '1760000000', type: 'text', text: { body: 'hello' } }],
                },
            }],
        }],
    }
}

afterEach(() => {
    vi.unstubAllGlobals()
})

describe('MetaProvider', () => {
    it('sends free-form text to the tenant phone number id', async () => {
        const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ messages: [{ id: 'wamid.out' }] }), { status: 200 }))
        vi.stubGlobal('fetch', fetchMock)
        const provider = new MetaProvider(config)

        await expect(provider.sendText({ accountExternalId: '15550001111', recipientExternalId: 'whatsapp:+2348000000000', text: 'hi' })).resolves.toEqual({ externalMessageId: 'wamid.out' })

        const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
        expect(url).toBe('https://graph.facebook.com/v21.0/109/messages')
        expect((init.headers as Record<string, string>).authorization).toBe('Bearer tenant-token')
        expect(JSON.parse(init.body as string)).toMatchObject({ messaging_product: 'whatsapp', to: '2348000000000', type: 'text', text: { body: 'hi' } })
    })

    it('sends templates by name and language with positional body parameters', async () => {
        const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ messages: [{ id: 'wamid.tpl' }] }), { status: 200 }))
        vi.stubGlobal('fetch', fetchMock)
        const provider = new MetaProvider(config)

        await provider.sendTemplate({
            accountExternalId: '15550001111',
            recipientExternalId: '+2348000000000',
            template: { contentSid: 'HX-ignored', name: 'ticket_update', language: 'en_US' },
            variables: { '2': 'second', '1': 'first', '10': 'tenth' },
        })

        const body = JSON.parse((fetchMock.mock.calls[0] as [string, RequestInit])[1].body as string)
        expect(body.template).toMatchObject({ name: 'ticket_update', language: { code: 'en_US' } })
        expect(body.template.components[0].parameters.map((parameter: { text: string }) => parameter.text)).toEqual(['first', 'second', 'tenth'])
    })

    it('parses inbound text messages', () => {
        const [message] = new MetaProvider(config).parseInbound(inboundPayload())
        expect(message).toMatchObject({
            provider: 'meta',
            externalMessageId: 'wamid.1',
            accountExternalId: '15550001111',
            senderExternalId: '2348000000000',
            senderName: 'Ada',
            channel: 'WHATSAPP',
            content: { type: 'text', text: 'hello' },
        })
        expect(message.receivedAt.getTime()).toBe(1_760_000_000_000)
    })

    it('ignores non-text messages rather than inventing empty text', () => {
        const payload = { entry: [{ id: '555', changes: [{ value: { metadata: { display_phone_number: '15550001111' }, messages: [{ id: 'wamid.2', from: '234', type: 'image', image: { id: 'x' } }] } }] }] }
        expect(new MetaProvider(config).parseInbound(payload)).toEqual([])
    })

    it('parses delivery status with error detail', () => {
        const payload = { entry: [{ id: '555', changes: [{ value: { metadata: { display_phone_number: '15550001111' }, statuses: [{ id: 'wamid.out', status: 'failed', errors: [{ code: 131047, title: 'Re-engagement message' }] }] } }] }] }
        expect(new MetaProvider(config).parseStatus(payload)).toEqual({
            externalMessageId: 'wamid.out',
            accountExternalId: '15550001111',
            status: 'failed',
            errorCode: '131047',
            errorMessage: 'Re-engagement message',
        })
    })
})

describe('verifyMetaSignature', () => {
    const secret = 'app-secret'
    const raw = JSON.stringify(inboundPayload())
    const valid = `sha256=${createHmac('sha256', secret).update(raw).digest('hex')}`

    it('accepts a signature over the exact raw body', () => {
        expect(verifyMetaSignature(secret, valid, raw)).toBe(true)
    })

    it('rejects a tampered body, a wrong secret, and a missing header', () => {
        expect(verifyMetaSignature(secret, valid, `${raw} `)).toBe(false)
        expect(verifyMetaSignature('other-secret', valid, raw)).toBe(false)
        expect(verifyMetaSignature(secret, undefined, raw)).toBe(false)
        expect(verifyMetaSignature(secret, valid.replace('sha256=', ''), raw)).toBe(false)
    })

    it('reads the WABA id only as an attribution hint', () => {
        expect(metaWabaIds(inboundPayload())).toEqual(['555'])
    })
})

describe('resolveMessagingProvider', () => {
    it('builds a Meta provider from per-tenant stored credentials', () => {
        const provider = resolveMessagingProvider(
            { id: 'ca-1', provider: 'meta', externalId: '15550001111', credentials: { accessToken: 'tok', phoneNumberId: '109', wabaId: '555' } },
            {}
        )
        expect(provider.name).toBe('meta')
    })

    it('falls back to platform Twilio credentials only for Twilio accounts', () => {
        const provider = resolveMessagingProvider(
            { id: 'ca-2', provider: 'twilio', externalId: 'whatsapp:+14155238886', credentials: {} },
            { TWILIO_ACCOUNT_SID: 'AC1', TWILIO_AUTH_TOKEN: 'tok' }
        )
        expect(provider.name).toBe('twilio')
    })

    it('fails rather than substituting a provider when Meta credentials are missing', () => {
        expect(() => resolveMessagingProvider({ id: 'ca-3', provider: 'meta', externalId: '15550001111', credentials: {} }, { TWILIO_ACCOUNT_SID: 'AC1', TWILIO_AUTH_TOKEN: 'tok' })).toThrow(ProviderConfigError)
    })

    it('rejects an unknown provider name', () => {
        expect(() => resolveMessagingProvider({ id: 'ca-4', provider: 'sms-gateway', externalId: 'x' }, {})).toThrow(ProviderConfigError)
    })
})
