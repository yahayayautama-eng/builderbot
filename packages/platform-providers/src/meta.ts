import type { InboundMessage, MessagingProvider, SendTemplateInput, SendTextInput, SentMessage, TemplateApproval, TemplateMessagingProvider, TemplateRef } from '@platform/shared-types'
import { createHmac, timingSafeEqual } from 'node:crypto'

import { asArray, asRecord, orderedVariables, stringValue, timestampValue } from './internal'
import type { ProviderStatusUpdate } from './status'

export type MetaConfig = {
    /** Per-tenant WhatsApp Business access token. Never read from process env. */
    accessToken: string
    /** The tenant's WhatsApp phone number id; the send endpoint is scoped to it. */
    phoneNumberId: string
    /** WhatsApp Business Account id; required only for template management. */
    wabaId?: string
    baseUrl?: string
    apiVersion?: string
}

const DEFAULT_API_VERSION = 'v21.0'

export class MetaProvider implements MessagingProvider, TemplateMessagingProvider {
    public readonly name = 'meta'

    public constructor(private readonly config: MetaConfig) {}

    public async sendText(input: SendTextInput): Promise<SentMessage> {
        return this.sendMessage({
            messaging_product: 'whatsapp',
            recipient_type: 'individual',
            to: normalizeNumber(input.recipientExternalId),
            type: 'text',
            text: { preview_url: false, body: input.text },
            ...(input.replyToExternalId ? { context: { message_id: input.replyToExternalId } } : {}),
        })
    }

    public async sendTemplate(input: SendTemplateInput): Promise<SentMessage> {
        if (!input.template.name) throw new Error('Meta template sends require a registered template name')
        const parameters = orderedVariables(input.variables).map((text) => ({ type: 'text', text }))
        return this.sendMessage({
            messaging_product: 'whatsapp',
            recipient_type: 'individual',
            to: normalizeNumber(input.recipientExternalId),
            type: 'template',
            template: {
                name: input.template.name,
                language: { code: input.template.language },
                ...(parameters.length > 0 ? { components: [{ type: 'body', parameters }] } : {}),
            },
        })
    }

    public async fetchTemplateApproval(template: TemplateRef): Promise<TemplateApproval> {
        if (!this.config.wabaId) throw new Error('Meta template status requires a WhatsApp Business Account id')
        const name = template.name
        const url = new URL(`${this.endpoint(this.config.wabaId)}/message_templates`)
        url.searchParams.set('name', name)
        url.searchParams.set('language', template.language)
        const response = await fetch(url, { headers: { authorization: `Bearer ${this.config.accessToken}` } })
        if (!response.ok) throw new Error(`Meta template status fetch failed with status ${response.status}`)
        const entries = asArray(asRecord(await response.json())?.data)
        const match = asRecord(entries.find((entry) => stringValue(asRecord(entry)?.name) === name))
        if (!match) throw new Error(`Meta did not return a template named ${name}`)
        const status = stringValue(match.status)
        if (!status) throw new Error('Meta template response did not include a status')
        return { status, rejectionReason: stringValue(match.rejected_reason), category: stringValue(match.category) }
    }

    public parseInbound(payload: unknown): InboundMessage[] {
        const inbound: InboundMessage[] = []
        for (const value of changeValues(payload)) {
            const accountExternalId = stringValue(asRecord(value.metadata)?.display_phone_number)
            if (!accountExternalId) continue
            const contactName = stringValue(asRecord(asRecord(asArray(value.contacts)[0])?.profile)?.name)
            for (const entry of asArray(value.messages)) {
                const message = asRecord(entry)
                const externalMessageId = stringValue(message?.id)
                const senderExternalId = stringValue(message?.from)
                const text = stringValue(asRecord(message?.text)?.body)
                if (!externalMessageId || !senderExternalId || !text) continue
                inbound.push({
                    provider: this.name,
                    externalMessageId,
                    accountExternalId,
                    conversationExternalId: senderExternalId,
                    senderExternalId,
                    senderName: contactName,
                    channel: 'WHATSAPP',
                    content: { type: 'text', text },
                    receivedAt: new Date(timestampValue(message?.timestamp)),
                    raw: message,
                })
            }
        }
        return inbound
    }

    public parseStatus(payload: unknown): ProviderStatusUpdate | undefined {
        for (const value of changeValues(payload)) {
            const accountExternalId = stringValue(asRecord(value.metadata)?.display_phone_number)
            const status = asRecord(asArray(value.statuses)[0])
            const externalMessageId = stringValue(status?.id)
            const statusName = stringValue(status?.status)
            if (!accountExternalId || !externalMessageId || !statusName) continue
            const error = asRecord(asArray(status?.errors)[0])
            return {
                externalMessageId,
                accountExternalId,
                status: statusName,
                errorCode: error?.code === undefined ? undefined : String(error.code),
                errorMessage: stringValue(error?.title) ?? stringValue(error?.message),
            }
        }
        return undefined
    }

    /** Calls the phone-number node to prove the token and id belong together. */
    public async verifyCredentials(): Promise<void> {
        const response = await fetch(this.endpoint(this.config.phoneNumberId), { headers: { authorization: `Bearer ${this.config.accessToken}` } })
        if (!response.ok) throw new Error(`Meta credential check failed with status ${response.status}`)
    }

    private async sendMessage(body: Record<string, unknown>): Promise<SentMessage> {
        if (!this.config.accessToken || !this.config.phoneNumberId) throw new Error('Meta credentials are not configured')
        const response = await fetch(`${this.endpoint(this.config.phoneNumberId)}/messages`, {
            method: 'POST',
            headers: { authorization: `Bearer ${this.config.accessToken}`, 'content-type': 'application/json' },
            body: JSON.stringify(body),
        })
        if (!response.ok) throw new Error(`Meta send failed with status ${response.status}`)
        const externalMessageId = stringValue(asRecord(asArray(asRecord(await response.json())?.messages)[0])?.id)
        if (!externalMessageId) throw new Error('Meta response did not include a message id')
        return { externalMessageId }
    }

    private endpoint(node: string): string {
        return `${(this.config.baseUrl ?? 'https://graph.facebook.com').replace(/\/$/, '')}/${this.config.apiVersion ?? DEFAULT_API_VERSION}/${encodeURIComponent(node)}`
    }
}

/**
 * Verifies the app-level `X-Hub-Signature-256` over the exact bytes Meta sent.
 * Must run before any tenant is derived from the payload.
 */
export function verifyMetaSignature(appSecret: string, signature: string | undefined, rawBody: Buffer | string): boolean {
    if (!signature?.startsWith('sha256=')) return false
    const expected = `sha256=${createHmac('sha256', appSecret).update(rawBody).digest('hex')}`
    const supplied = Buffer.from(signature)
    const expectedBuffer = Buffer.from(expected)
    return supplied.length === expectedBuffer.length && timingSafeEqual(supplied, expectedBuffer)
}

/** The WABA id Meta attributes the payload to, read only after signature verification. */
export function metaWabaIds(payload: unknown): readonly string[] {
    return asArray(asRecord(payload)?.entry)
        .map((entry) => stringValue(asRecord(entry)?.id))
        .filter((id): id is string => Boolean(id))
}

function changeValues(payload: unknown): Record<string, unknown>[] {
    const values: Record<string, unknown>[] = []
    for (const entry of asArray(asRecord(payload)?.entry)) {
        for (const change of asArray(asRecord(entry)?.changes)) {
            const value = asRecord(asRecord(change)?.value)
            if (value) values.push(value)
        }
    }
    return values
}

function normalizeNumber(value: string): string {
    return value.replace(/^whatsapp:/, '').replace(/^\+/, '')
}
