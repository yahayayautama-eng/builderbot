import type { MessagingProvider, MessagingProviderName, TemplateMessagingProvider } from '@platform/shared-types'

import { asRecord, stringValue } from './internal'
import { MetaProvider } from './meta'
import { decryptSecret, SecretKeyError } from './secrets'
import type { ProviderStatusUpdate } from './status'
import { TwilioProvider } from './twilio'

/** The subset of a `ChannelAccount` row needed to build a provider. */
export type ChannelAccountConfig = {
    id: string
    provider: string
    externalId: string
    credentials?: unknown
}

/** Platform-wide provider settings. Never holds a tenant's own credentials. */
export type ProviderEnv = {
    TWILIO_ACCOUNT_SID?: string
    TWILIO_AUTH_TOKEN?: string
    TWILIO_STATUS_CALLBACK_URL?: string
    META_API_VERSION?: string
    META_GRAPH_BASE_URL?: string
    /** Base64 32-byte key used to decrypt ChannelAccount.credentials. */
    CREDENTIALS_ENCRYPTION_KEY?: string
}

export type ResolvedMessagingProvider = MessagingProvider &
    TemplateMessagingProvider & {
        parseStatus(payload: unknown): ProviderStatusUpdate | undefined
        verifyCredentials(): Promise<void>
    }

export class ProviderConfigError extends Error {
    public readonly statusCode = 503

    public constructor(
        public readonly channelAccountId: string,
        public readonly provider: string,
        detail: string
    ) {
        super(`Channel account ${channelAccountId} cannot send via ${provider}: ${detail}`)
        this.name = 'ProviderConfigError'
    }
}

/**
 * Builds the provider for one channel account. Throws rather than falling back to
 * another provider: sender identity, template approvals, and billing are all bound
 * to the credentialed account, so a substitute would message the customer from the
 * wrong business.
 */
export function resolveMessagingProvider(account: ChannelAccountConfig, env: ProviderEnv): ResolvedMessagingProvider {
    // Decrypt here rather than at each caller, so every send path is covered.
    let decrypted: unknown
    try {
        decrypted = decryptSecret(account.credentials, env.CREDENTIALS_ENCRYPTION_KEY)
    } catch (error) {
        throw new ProviderConfigError(
            account.id,
            account.provider,
            error instanceof SecretKeyError ? error.message : 'stored credentials could not be decrypted'
        )
    }
    const credentials = asRecord(decrypted) ?? {}
    switch (account.provider) {
        case 'twilio': {
            const accountSid = stringValue(credentials.accountSid) ?? env.TWILIO_ACCOUNT_SID
            const authToken = stringValue(credentials.authToken) ?? env.TWILIO_AUTH_TOKEN
            if (!accountSid || !authToken)
                throw new ProviderConfigError(account.id, account.provider, 'no Twilio credentials are configured')
            return new TwilioProvider({
                accountSid,
                authToken,
                from: account.externalId,
                statusCallbackUrl: env.TWILIO_STATUS_CALLBACK_URL,
            })
        }
        case 'meta': {
            const accessToken = stringValue(credentials.accessToken)
            const phoneNumberId = stringValue(credentials.phoneNumberId)
            if (!accessToken)
                throw new ProviderConfigError(account.id, account.provider, 'no Meta access token is stored')
            if (!phoneNumberId)
                throw new ProviderConfigError(account.id, account.provider, 'no Meta phone number id is stored')
            return new MetaProvider({
                accessToken,
                phoneNumberId,
                wabaId: stringValue(credentials.wabaId),
                apiVersion: env.META_API_VERSION,
                baseUrl: env.META_GRAPH_BASE_URL,
            })
        }
        default:
            throw new ProviderConfigError(account.id, account.provider, 'the provider is not supported')
    }
}

export function isMessagingProviderName(value: string): value is MessagingProviderName {
    return value === 'twilio' || value === 'meta'
}

/**
 * Proves the stored credentials work before a channel account is accepted, so a
 * failure at send time means a revoked token rather than a typo at setup.
 */
export async function verifyChannelCredentials(account: ChannelAccountConfig, env: ProviderEnv): Promise<void> {
    const provider = resolveMessagingProvider(account, env)
    try {
        await provider.verifyCredentials()
    } catch (error) {
        throw new ProviderConfigError(
            account.id,
            account.provider,
            error instanceof Error ? error.message : 'the credential check failed'
        )
    }
}
