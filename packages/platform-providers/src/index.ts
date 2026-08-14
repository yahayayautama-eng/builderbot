import type { AIProvider, GenerateReplyInput, GeneratedReply } from '@platform/shared-types'

import { asRecord, type JsonRecord } from './internal'

export {
    assertWhatsAppFreeformAllowed,
    isWithinWhatsAppServiceWindow,
    WHATSAPP_SERVICE_WINDOW_MS,
    WHATSAPP_TEMPLATE_REQUIRED,
} from './messaging-window'
export { MetaProvider, type MetaConfig, metaWabaIds, verifyMetaSignature } from './meta'
export {
    type ChannelAccountConfig,
    isMessagingProviderName,
    ProviderConfigError,
    type ProviderEnv,
    type ResolvedMessagingProvider,
    resolveMessagingProvider,
    verifyChannelCredentials,
} from './resolve'
export {
    decryptSecret,
    type EncryptedSecret,
    encryptSecret,
    generateCredentialsKey,
    isEncryptedSecret,
    isProtected,
    SecretKeyError,
} from './secrets'
export type { ProviderStatusUpdate } from './status'
export { TwilioProvider, type TwilioConfig, type TwilioStatusUpdate, validateTwilioSignature } from './twilio'

export type NvidiaNimConfig = { baseUrl: string; apiKey: string; model: string }

export class NvidiaNimProvider implements AIProvider {
    public readonly name = 'nvidia-nim'

    public constructor(private readonly config: NvidiaNimConfig) {}

    public async generateReply(input: GenerateReplyInput): Promise<GeneratedReply> {
        const messages = [
            ...(input.systemPrompt ? [{ role: 'system', content: input.systemPrompt }] : []),
            ...input.turns,
        ]
        const response = await fetch(`${this.config.baseUrl.replace(/\/$/, '')}/chat/completions`, {
            method: 'POST',
            headers: { authorization: `Bearer ${this.config.apiKey}`, 'content-type': 'application/json' },
            body: JSON.stringify({ model: input.model ?? this.config.model, messages, temperature: 0.2 }),
        })
        if (!response.ok) throw new Error(`NVIDIA NIM request failed with status ${response.status}`)
        const body: unknown = await response.json()
        const text = (
            ((asRecord(body)?.choices as unknown[] | undefined)?.[0] as JsonRecord | undefined)?.message as
                | JsonRecord
                | undefined
        )?.content
        if (typeof text !== 'string' || !text.trim()) throw new Error('NVIDIA NIM response did not include text')
        return { provider: this.name, model: input.model ?? this.config.model, text }
    }
}

export class AIProviderRouter implements AIProvider {
    public readonly name = 'router'

    public constructor(private readonly providers: readonly AIProvider[]) {}

    public generateReply(input: GenerateReplyInput): Promise<GeneratedReply> {
        const provider = this.providers[0]
        if (!provider) return Promise.reject(new Error('No AI provider is configured'))
        return provider.generateReply(input)
    }
}
