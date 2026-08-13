export const ROLE_NAMES = ['OWNER', 'ADMIN', 'MANAGER', 'AGENT', 'VIEWER'] as const

export type RoleName = (typeof ROLE_NAMES)[number]

export const HELP_DESK_ROLE_NAMES = [
    'HELPDESK_ADMIN',
    'HELPDESK_MANAGER',
    'HELPDESK_AGENT',
    'DEPARTMENT_APPROVER',
    'AUDITOR',
    'REQUESTER',
] as const

export const CORE_PERMISSION_KEYS = [
    'organizations.read',
    'organizations.manage',
    'memberships.read',
    'memberships.manage',
    'roles.read',
    'roles.manage',
    'audit_logs.read',
    'branches.read',
    'branches.manage',
] as const

export type PermissionKey = (typeof CORE_PERMISSION_KEYS)[number] | `${string}.${string}`

export type OrganizationId = string
export type UserId = string

export type MessagingChannel = 'WHATSAPP' | 'INSTAGRAM' | 'TELEGRAM' | 'EMAIL'
export type MessageDirection = 'INBOUND' | 'OUTBOUND'
export type MessageContent = { type: 'text'; text: string }

export type InboundMessage = {
    provider: string
    externalMessageId: string
    accountExternalId: string
    conversationExternalId: string
    senderExternalId: string
    senderName?: string
    channel: MessagingChannel
    content: MessageContent
    receivedAt: Date
    raw: unknown
}

export type SendTextInput = {
    accountExternalId: string
    recipientExternalId: string
    text: string
    replyToExternalId?: string
}

export const MESSAGING_PROVIDER_NAMES = ['twilio', 'meta'] as const

export type MessagingProviderName = (typeof MESSAGING_PROVIDER_NAMES)[number]

/**
 * Identifies an approved template across providers. Twilio addresses templates by
 * `contentSid`; Meta addresses them by name and language within the tenant's WABA.
 */
export type TemplateRef = {
    contentSid?: string
    name: string
    language: string
}

export type SendTemplateInput = {
    accountExternalId: string
    recipientExternalId: string
    template: TemplateRef
    variables?: Record<string, string>
}

export type TemplateApproval = { status: string; rejectionReason?: string; category?: string }

export type SentMessage = { externalMessageId: string }

export interface MessagingProvider {
    readonly name: string
    parseInbound(payload: unknown): InboundMessage[]
    sendText(input: SendTextInput): Promise<SentMessage>
}

export interface TemplateMessagingProvider {
    sendTemplate(input: SendTemplateInput): Promise<SentMessage>
    fetchTemplateApproval(template: TemplateRef): Promise<TemplateApproval>
}

/**
 * Submitting a template for review is provider-specific and not universally
 * available, so it is kept off {@link TemplateMessagingProvider}.
 */
export interface TemplateSubmittingProvider {
    submitTemplateApproval(template: TemplateRef, category: 'UTILITY' | 'AUTHENTICATION' | 'MARKETING'): Promise<TemplateApproval>
}

export type ConversationTurn = { role: 'user' | 'assistant' | 'system'; content: string }

export type GenerateReplyInput = {
    model?: string
    systemPrompt?: string
    turns: readonly ConversationTurn[]
}

export type GeneratedReply = { text: string; model: string; provider: string; usage?: { inputTokens?: number; outputTokens?: number } }

export interface AIProvider {
    readonly name: string
    generateReply(input: GenerateReplyInput): Promise<GeneratedReply>
}

export const INBOUND_MESSAGE_QUEUE = 'platform.inbound-message'
export const SEND_MESSAGE_QUEUE = 'platform.send-message'

export const PLATFORM_EVENT_NAMES = [
    'conversation.message.received',
    'conversation.message.sent',
    'conversation.message.failed',
    'conversation.handoff.requested',
    'ai.run.completed',
    'ai.run.failed',
] as const

export type PlatformEventName = (typeof PLATFORM_EVENT_NAMES)[number]

export type PlatformEvent = {
    name: PlatformEventName
    organizationId: string
    aggregateId: string
    metadata?: Record<string, unknown>
}

export type InboundMessageJob = {
    organizationId: string
    channelAccountId: string
    conversationId: string
    messageId: string
}

export type SendMessageJob = {
    organizationId: string
    conversationId: string
    sourceMessageId: string
    accountExternalId: string
    recipientExternalId: string
    replyToExternalId: string
    text: string
    provider: string
    model: string
}
