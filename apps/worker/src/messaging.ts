import type { PrismaClient } from '@platform/database'
import { type ChannelAccountConfig, type ProviderEnv, type ResolvedMessagingProvider, resolveMessagingProvider } from '@platform/providers'
import type { TemplateRef } from '@platform/shared-types'

/** Builds the provider for whichever channel account a job belongs to. */
export type MessagingResolver = (account: ChannelAccountConfig) => ResolvedMessagingProvider

export function createMessagingResolver(env: ProviderEnv): MessagingResolver {
    return (account) => resolveMessagingProvider(account, env)
}

export async function findOrganizationChannel(database: PrismaClient, organizationId: string): Promise<ChannelAccountConfig | null> {
    return database.channelAccount.findFirst({
        where: { organizationId, isActive: true },
        orderBy: { createdAt: 'asc' },
        select: { id: true, provider: true, externalId: true, credentials: true },
    })
}

/** Mirrors the API: Twilio addresses templates by ContentSid, Meta by name and language. */
export function templateRef(template: { contentSid: string; friendlyName: string; language: string }): TemplateRef {
    return { contentSid: template.contentSid, name: toTemplateName(template.friendlyName), language: template.language }
}

export function toTemplateName(value: string): string {
    return value.toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 512) || 'nuvrenta_template'
}
