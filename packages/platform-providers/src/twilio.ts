import type { InboundMessage, MessagingProvider, SendTemplateInput, SendTextInput, SentMessage, TemplateApproval, TemplateMessagingProvider, TemplateRef, TemplateSubmittingProvider } from '@platform/shared-types'
import { createHmac, timingSafeEqual } from 'node:crypto'

import { asRecord, stringValue, timestampValue } from './internal'
import type { ProviderStatusUpdate } from './status'

export type TwilioConfig = { accountSid: string; authToken: string; from: string; statusCallbackUrl?: string; baseUrl?: string; contentBaseUrl?: string }

/** @deprecated Use {@link ProviderStatusUpdate}; status shape is provider-agnostic. */
export type TwilioStatusUpdate = ProviderStatusUpdate

export class TwilioProvider implements MessagingProvider, TemplateMessagingProvider, TemplateSubmittingProvider {
    public readonly name = 'twilio'

    public constructor(private readonly config: TwilioConfig) {}

    public async sendText(input: SendTextInput): Promise<SentMessage> {
        if (!this.config.accountSid || !this.config.authToken) throw new Error('Twilio credentials are not configured')
        const body = new URLSearchParams({ From: channelAddress(this.config.from), To: channelAddress(input.recipientExternalId), Body: input.text })
        if (this.config.statusCallbackUrl) body.set('StatusCallback', this.config.statusCallbackUrl)
        const response = await fetch(`${this.config.baseUrl ?? 'https://api.twilio.com'}/2010-04-01/Accounts/${this.config.accountSid}/Messages.json`, {
            method: 'POST',
            headers: { authorization: `Basic ${Buffer.from(`${this.config.accountSid}:${this.config.authToken}`).toString('base64')}`, 'content-type': 'application/x-www-form-urlencoded' },
            body,
        })
        if (!response.ok) throw new Error(`Twilio send failed with status ${response.status}`)
        const result: unknown = await response.json()
        const externalMessageId = stringValue(asRecord(result)?.sid)
        if (!externalMessageId) throw new Error('Twilio response did not include a message id')
        return { externalMessageId }
    }

    public async sendTemplate(input: SendTemplateInput): Promise<SentMessage> {
        if (!this.config.accountSid || !this.config.authToken) throw new Error('Twilio credentials are not configured')
        if (!input.template.contentSid) throw new Error('Twilio template sends require a ContentSid')
        const body = new URLSearchParams({ From: channelAddress(this.config.from), To: channelAddress(input.recipientExternalId), ContentSid: input.template.contentSid })
        if (input.variables && Object.keys(input.variables).length > 0) body.set('ContentVariables', JSON.stringify(input.variables))
        if (this.config.statusCallbackUrl) body.set('StatusCallback', this.config.statusCallbackUrl)
        const response = await fetch(`${this.config.baseUrl ?? 'https://api.twilio.com'}/2010-04-01/Accounts/${this.config.accountSid}/Messages.json`, {
            method: 'POST',
            headers: { authorization: `Basic ${Buffer.from(`${this.config.accountSid}:${this.config.authToken}`).toString('base64')}`, 'content-type': 'application/x-www-form-urlencoded' },
            body,
        })
        if (!response.ok) throw new Error(`Twilio template send failed with status ${response.status}`)
        const result: unknown = await response.json()
        const externalMessageId = stringValue(asRecord(result)?.sid)
        if (!externalMessageId) throw new Error('Twilio response did not include a message id')
        return { externalMessageId }
    }

    public async fetchTemplateApproval(template: TemplateRef): Promise<TemplateApproval> {
        if (!this.config.accountSid || !this.config.authToken) throw new Error('Twilio credentials are not configured')
        if (!template.contentSid) throw new Error('Twilio template status requires a ContentSid')
        const response = await fetch(`${this.config.contentBaseUrl ?? 'https://content.twilio.com'}/v1/Content/${encodeURIComponent(template.contentSid)}/ApprovalRequests`, {
            headers: { authorization: `Basic ${Buffer.from(`${this.config.accountSid}:${this.config.authToken}`).toString('base64')}` },
        })
        if (!response.ok) throw new Error(`Twilio template status fetch failed with status ${response.status}`)
        const result = asRecord(await response.json())
        const approval = asRecord(result?.whatsapp)
        const status = stringValue(approval?.status)
        if (!status) throw new Error('Twilio template status response did not include WhatsApp approval status')
        return { status, rejectionReason: stringValue(approval?.rejection_reason), category: stringValue(approval?.category) }
    }

    public async submitTemplateApproval(template: TemplateRef, category: 'UTILITY' | 'AUTHENTICATION' | 'MARKETING'): Promise<TemplateApproval> {
        if (!this.config.accountSid || !this.config.authToken) throw new Error('Twilio credentials are not configured')
        if (!template.contentSid) throw new Error('Twilio template submission requires a ContentSid')
        const response = await fetch(`${this.config.contentBaseUrl ?? 'https://content.twilio.com'}/v1/Content/${encodeURIComponent(template.contentSid)}/ApprovalRequests/whatsapp`, {
            method: 'POST',
            headers: { authorization: `Basic ${Buffer.from(`${this.config.accountSid}:${this.config.authToken}`).toString('base64')}`, 'content-type': 'application/json' },
            body: JSON.stringify({ name: template.name, category }),
        })
        if (!response.ok) throw new Error(`Twilio template submission failed with status ${response.status}`)
        const result = asRecord(await response.json())
        const status = stringValue(result?.status)
        if (!status) throw new Error('Twilio template submission response did not include a status')
        return { status, rejectionReason: stringValue(result?.rejection_reason) }
    }

    public parseInbound(payload: unknown): InboundMessage[] {
        const data = asRecord(payload)
        const externalMessageId = stringValue(data?.MessageSid)
        const senderExternalId = normalizeChannelAddress(stringValue(data?.From))
        const accountExternalId = normalizeChannelAddress(stringValue(data?.To) ?? this.config.from)
        const text = stringValue(data?.Body)
        if (!externalMessageId || !senderExternalId || !accountExternalId || !text) return []
        return [{
            provider: this.name,
            externalMessageId,
            accountExternalId,
            conversationExternalId: senderExternalId,
            senderExternalId,
            senderName: stringValue(data?.ProfileName),
            channel: 'WHATSAPP',
            content: { type: 'text', text },
            receivedAt: new Date(timestampValue(data?.DateCreated)),
            raw: data,
        }]
    }

    /** Fetches the account node to prove the SID and auth token are usable. */
    public async verifyCredentials(): Promise<void> {
        if (!this.config.accountSid || !this.config.authToken) throw new Error('Twilio credentials are not configured')
        const response = await fetch(`${this.config.baseUrl ?? 'https://api.twilio.com'}/2010-04-01/Accounts/${this.config.accountSid}.json`, {
            headers: { authorization: `Basic ${Buffer.from(`${this.config.accountSid}:${this.config.authToken}`).toString('base64')}` },
        })
        if (!response.ok) throw new Error(`Twilio credential check failed with status ${response.status}`)
    }

    public parseStatus(payload: unknown): ProviderStatusUpdate | undefined {
        const data = asRecord(payload)
        const externalMessageId = stringValue(data?.MessageSid)
        const accountExternalId = normalizeChannelAddress(stringValue(data?.To) ?? this.config.from)
        const status = stringValue(data?.MessageStatus)
        if (!externalMessageId || !accountExternalId || !status) return undefined
        return { externalMessageId, accountExternalId, status, errorCode: stringValue(data?.ErrorCode), errorMessage: stringValue(data?.ErrorMessage) }
    }
}

export function validateTwilioSignature(authToken: string, signature: string | undefined, url: string, payload: Record<string, string>): boolean {
    if (!signature) return false
    const data = Object.keys(payload).sort().reduce((value, key) => value + key + payload[key], url)
    const expected = createHmac('sha1', authToken).update(data).digest('base64')
    const suppliedBuffer = Buffer.from(signature)
    const expectedBuffer = Buffer.from(expected)
    return suppliedBuffer.length === expectedBuffer.length && timingSafeEqual(suppliedBuffer, expectedBuffer)
}

function channelAddress(value: string): string {
    return value.startsWith('whatsapp:') ? value : `whatsapp:${value}`
}

function normalizeChannelAddress(value: string | undefined): string | undefined {
    return value?.replace(/^whatsapp:/, '')
}
