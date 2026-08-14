import {
    createOpaqueToken,
    hashOpaqueToken,
    hashPassword,
    RESET_TOKEN_TTL_MS,
    SESSION_COOKIE,
    SESSION_TTL_MS,
    timingSafeEqualString,
    verifyPassword,
} from '@platform/auth'
import {
    BillingError,
    ensureOrganizationBilling,
    getBillingSnapshot,
    initializePaystackSubscription,
    updateOnboarding,
    verifyPaystackTransaction,
    verifyPaystackWebhook,
} from '@platform/billing'
import {
    addRestaurantCartItem,
    checkoutRestaurantCart,
    createRestaurantOrder,
    getRestaurantAnalytics,
    getRestaurantCart,
    removeRestaurantCartItem,
    RestaurantOrderError,
    updateRestaurantCart,
    updateRestaurantDelivery,
    updateRestaurantOrderStatus,
} from '@platform/commerce'
import { captureError, loadServerEnv } from '@platform/config'
import { summarizeConversation } from '@platform/crm'
import { getDatabase, type Prisma, type PrismaClient } from '@platform/database'
import {
    isEmailConfigured,
    sendContactVerificationOtp,
    sendHelpdeskTicketEmail,
    sendPasswordResetEmail,
} from '@platform/email'
import {
    assertOrganizationAccess,
    assertPermission,
    AuthorizationError,
    can,
    type AccessContext,
} from '@platform/permissions'
import {
    AIProviderRouter,
    assertWhatsAppFreeformAllowed,
    type ChannelAccountConfig,
    encryptSecret,
    isProtected,
    isWithinWhatsAppServiceWindow,
    MetaProvider,
    NvidiaNimProvider,
    ProviderConfigError,
    type ProviderStatusUpdate,
    resolveMessagingProvider,
    TwilioProvider,
    validateTwilioSignature,
    verifyChannelCredentials,
    verifyMetaSignature,
} from '@platform/providers'
import {
    BookingConflictError,
    cancelAppointment,
    createAppointment,
    initializePaystackDeposit,
    listAppointmentDashboard,
    listAvailability,
    verifyPaystackDeposit,
} from '@platform/receptionist'
import { allowRateLimit, createInboundMessageQueue, type InboundMessageQueue } from '@platform/redis'
import type {
    InboundMessage,
    InboundMessageJob,
    MessagingProviderName,
    PermissionKey,
    TemplateRef,
    TemplateSubmittingProvider,
} from '@platform/shared-types'
import Fastify, { type FastifyInstance } from 'fastify'
import { randomInt, randomUUID } from 'node:crypto'
import { z } from 'zod'

import {
    buildKnowledgeChunks,
    KNOWLEDGE_RELEVANCE_FLOOR,
    type KnowledgeRetrievedChunk,
    knowledgeTerms,
    retrieveKnowledgeChunks,
} from './helpdesk-rag'
import {
    createAuthenticatedUserMiddleware,
    createTenantContextMiddleware,
    getHeaderValue,
    getSessionToken,
    TenantContextError,
} from './middleware/tenant-context'

const userInputSchema = z.object({
    email: z.string().email(),
    name: z.string().trim().min(1).max(120).optional(),
    password: z.string().min(12).max(200),
})

const organizationInputSchema = z.object({
    name: z.string().trim().min(2).max(120),
    slug: z
        .string()
        .trim()
        .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
        .min(2)
        .max(64),
})

const branchInputSchema = z.object({ name: z.string().trim().min(2).max(120) })
const organizationDeleteInputSchema = z.object({ confirmSlug: z.string().trim().min(1) })
const roleInputSchema = z.object({
    name: z.string().trim().min(2).max(64),
    permissions: z.array(z.string().regex(/^[a-z0-9_-]+\.[a-z0-9_-]+$/)).default([]),
})
const entitlementInputSchema = z.object({ enabled: z.boolean(), expiresAt: z.coerce.date().nullable().optional() })
const featureFlagInputSchema = z.object({
    enabled: z.boolean(),
    description: z.string().trim().max(240).nullable().optional(),
})
const loginInputSchema = z.object({ email: z.string().email(), password: z.string().min(1).max(200) })
const resetRequestSchema = z.object({ email: z.string().email() })
const resetConfirmSchema = z.object({ token: z.string().min(20), password: z.string().min(12).max(200) })
const membershipInputSchema = z.object({ email: z.string().email(), roleId: z.string().uuid() })
const membershipUpdateSchema = z
    .object({
        roleId: z.string().uuid().optional(),
        status: z.enum(['ACTIVE', 'SUSPENDED']).optional(),
    })
    .refine(
        (input) => input.roleId !== undefined || input.status !== undefined,
        'At least one membership field is required'
    )
const conversationQuerySchema = z.object({
    status: z.enum(['ACTIVE', 'HANDED_OFF', 'CLOSED']).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
})
const messageInputSchema = z
    .object({
        text: z.string().trim().min(1).max(10_000).optional(),
        templateId: z.string().uuid().optional(),
        variables: z.record(z.string(), z.string()).optional(),
        replyToExternalId: z.string().trim().max(200).optional(),
    })
    .refine((input) => input.text || input.templateId, 'Text or an approved template is required')
const messageTemplateInputSchema = z.object({
    contentSid: z.string().trim().min(1).max(200),
    friendlyName: z.string().trim().min(1).max(120),
    language: z.string().trim().min(2).max(32),
    category: z.enum(['UTILITY', 'AUTHENTICATION', 'MARKETING']),
    bodyVariables: z.array(z.string().trim().min(1).max(64)).default([]),
})
const handoffInputSchema = z.object({
    status: z.enum(['ACTIVE', 'HANDED_OFF', 'CLOSED']),
    assignedUserId: z.string().uuid().nullable().optional(),
})
const twilioChannelSchema = z.object({
    provider: z.literal('twilio'),
    externalId: z.string().trim().min(1).max(200),
    displayName: z.string().trim().min(1).max(120).optional(),
    credentials: z
        .object({ accountSid: z.string().trim().min(1).max(200), authToken: z.string().trim().min(1).max(200) })
        .optional(),
})
const metaChannelSchema = z.object({
    provider: z.literal('meta'),
    /** The tenant's display phone number, as Meta reports it on inbound webhooks. */
    externalId: z.string().trim().min(1).max(200),
    displayName: z.string().trim().min(1).max(120).optional(),
    credentials: z.object({
        accessToken: z.string().trim().min(1).max(500),
        phoneNumberId: z.string().trim().min(1).max(64),
        wabaId: z.string().trim().min(1).max(64),
    }),
})
const channelAccountInputSchema = z.discriminatedUnion('provider', [twilioChannelSchema, metaChannelSchema])
const overviewQuerySchema = z.object({ hours: z.coerce.number().int().min(1).max(720).default(24) })
const helpdeskDepartmentInputSchema = z.object({
    code: z
        .string()
        .trim()
        .regex(/^[A-Z0-9_-]+$/)
        .min(2)
        .max(16),
    name: z.string().trim().min(2).max(120),
    slug: z
        .string()
        .trim()
        .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
        .min(2)
        .max(64)
        .optional(),
})
const helpdeskCategoryInputSchema = z.object({
    departmentId: z.string().uuid(),
    name: z.string().trim().min(2).max(120),
    slug: z
        .string()
        .trim()
        .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
        .min(2)
        .max(64)
        .optional(),
})
const helpdeskTicketInputSchema = z.object({
    departmentId: z.string().uuid(),
    categoryId: z.string().uuid(),
    branchId: z.string().uuid().nullable().optional(),
    requesterContactId: z.string().uuid().nullable().optional(),
    requesterUserId: z.string().uuid().nullable().optional(),
    title: z.string().trim().min(3).max(200),
    description: z.string().trim().min(1).max(20_000),
    source: z.enum(['WHATSAPP', 'WEB', 'EMAIL', 'MANUAL', 'API']).default('MANUAL'),
    priority: z.enum(['LOW', 'NORMAL', 'HIGH', 'URGENT', 'CRITICAL']).default('NORMAL'),
    isConfidential: z.boolean().default(false),
})
const helpdeskPrioritySchema = z.enum(['LOW', 'NORMAL', 'HIGH', 'URGENT', 'CRITICAL'])
const helpdeskSlaPolicyInputSchema = z.object({
    name: z.string().trim().min(2).max(120),
    firstResponseMinutes: z.number().int().min(1).max(43_200),
    resolutionMinutes: z.number().int().min(1).max(43_200),
    isActive: z.boolean().default(true),
})
const helpdeskKnowledgeArticleInputSchema = z.object({
    title: z.string().trim().min(3).max(200),
    slug: z
        .string()
        .trim()
        .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
        .min(3)
        .max(100)
        .optional(),
    content: z.string().trim().min(20).max(100_000),
    departmentId: z.string().uuid().nullable().optional(),
    categoryId: z.string().uuid().nullable().optional(),
    isPublished: z.boolean().default(false),
})
const helpdeskKnowledgeQuerySchema = z.object({
    query: z.string().trim().max(200).optional(),
    departmentId: z.string().uuid().optional(),
    categoryId: z.string().uuid().optional(),
    limit: z.coerce.number().int().min(1).max(100).default(20),
})
const helpdeskTicketQuerySchema = z.object({
    status: z
        .enum([
            'NEW',
            'OPEN',
            'ASSIGNED',
            'IN_PROGRESS',
            'WAITING_REQUESTER',
            'WAITING_INTERNAL',
            'ESCALATED',
            'RESOLVED',
            'CLOSED',
            'CANCELLED',
        ])
        .optional(),
    priority: z.enum(['LOW', 'NORMAL', 'HIGH', 'URGENT', 'CRITICAL']).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
})
const helpdeskReportQuerySchema = z
    .object({
        from: z.coerce.date().optional(),
        to: z.coerce.date().optional(),
        limit: z.coerce.number().int().min(1).max(5_000).default(5_000),
    })
    .refine(
        (query) => !query.from || !query.to || query.from <= query.to,
        'The report start date must be before its end date'
    )
const staffDirectoryInputSchema = z.object({
    identifier: z.string().trim().min(2).max(120),
    email: z.string().email(),
    userId: z.string().uuid().nullable().optional(),
})
const contactVerificationRequestSchema = z.object({ staffIdentifier: z.string().trim().min(2).max(120) })
const contactVerificationConfirmSchema = z.object({ challengeId: z.string().uuid(), otp: z.string().regex(/^\d{6}$/) })
const aiSafetyInputSchema = z.object({
    monthlyCapNgn: z.number().min(0).max(1_000_000_000),
    redactionRelaxed: z.boolean(),
})
const receptionistServiceInputSchema = z.object({
    name: z.string().trim().min(2).max(120),
    slug: z
        .string()
        .trim()
        .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
        .optional(),
    description: z.string().trim().max(2_000).optional(),
    durationMinutes: z.number().int().min(5).max(480).default(30),
    priceKobo: z.number().int().min(0).max(2_000_000_000).default(0),
    depositRequired: z.boolean().default(false),
    depositAmountKobo: z.number().int().min(0).max(2_000_000_000).nullable().optional(),
    staffIds: z.array(z.string().uuid()).default([]),
})
const receptionistStaffInputSchema = z.object({
    displayName: z.string().trim().min(2).max(120),
    email: z.string().email().optional(),
    userId: z.string().uuid().nullable().optional(),
    serviceIds: z.array(z.string().uuid()).default([]),
})
const receptionistScheduleInputSchema = z
    .object({
        dayOfWeek: z.number().int().min(0).max(6),
        startMinute: z.number().int().min(0).max(1_439),
        endMinute: z.number().int().min(1).max(1_440),
        timezone: z.string().trim().min(1).max(80).default('Africa/Lagos'),
    })
    .refine((input) => input.endMinute > input.startMinute, 'Schedule end must be after start')
const receptionistAvailabilityQuerySchema = z.object({
    serviceId: z.string().uuid(),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    staffId: z.string().uuid().optional(),
})
const receptionistAppointmentInputSchema = z.object({
    contactId: z.string().uuid(),
    serviceId: z.string().uuid(),
    startAt: z.coerce.date(),
    staffId: z.string().uuid().optional(),
    branchId: z.string().uuid().nullable().optional(),
    conversationId: z.string().uuid().nullable().optional(),
    notes: z.string().trim().max(2_000).optional(),
})
const receptionistDashboardQuerySchema = z.object({ from: z.coerce.date().optional(), to: z.coerce.date().optional() })
const receptionistDepositInputSchema = z.object({ email: z.string().email(), callbackUrl: z.string().url().optional() })
const receptionistDepositVerifySchema = z.object({ reference: z.string().trim().min(3).max(200).optional() })
const helpdeskTicketUpdateSchema = z
    .object({
        status: z
            .enum([
                'NEW',
                'OPEN',
                'ASSIGNED',
                'IN_PROGRESS',
                'WAITING_REQUESTER',
                'WAITING_INTERNAL',
                'ESCALATED',
                'RESOLVED',
                'CLOSED',
                'CANCELLED',
            ])
            .optional(),
        priority: z.enum(['LOW', 'NORMAL', 'HIGH', 'URGENT', 'CRITICAL']).optional(),
        assignedAgentId: z.string().uuid().nullable().optional(),
        departmentId: z.string().uuid().optional(),
        categoryId: z.string().uuid().optional(),
        reason: z.string().trim().max(500).optional(),
    })
    .refine((input) => Object.keys(input).some((key) => key !== 'reason'), 'At least one ticket field is required')
const helpdeskCommentSchema = z.object({
    body: z.string().trim().min(1).max(20_000),
    isInternal: z.boolean().default(false),
})
const crmPipelineInputSchema = z.object({
    name: z.string().trim().min(2).max(120),
    slug: z
        .string()
        .trim()
        .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
        .optional(),
})
const crmStageInputSchema = z.object({
    name: z.string().trim().min(2).max(120),
    slug: z
        .string()
        .trim()
        .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
        .optional(),
    position: z.number().int().min(0).max(100),
})
const crmLeadInputSchema = z.object({
    contactId: z.string().uuid(),
    source: z.enum(['WHATSAPP', 'WEB', 'MANUAL', 'API']).default('MANUAL'),
    assignedUserId: z.string().uuid().nullable().optional(),
})
const crmLeadUpdateSchema = z
    .object({
        status: z.enum(['NEW', 'QUALIFIED', 'UNQUALIFIED', 'CONVERTED', 'LOST']).optional(),
        assignedUserId: z.string().uuid().nullable().optional(),
        lostReason: z.string().trim().max(500).nullable().optional(),
    })
    .refine((input) => Object.keys(input).length > 0, 'At least one lead field is required')
const crmDealInputSchema = z.object({
    pipelineId: z.string().uuid(),
    stageId: z.string().uuid(),
    title: z.string().trim().min(2).max(200),
    valueKobo: z.number().int().min(0).max(2_000_000_000).default(0),
    ownerUserId: z.string().uuid().nullable().optional(),
    expectedCloseAt: z.coerce.date().nullable().optional(),
})
const crmDealUpdateSchema = z
    .object({
        stageId: z.string().uuid().optional(),
        status: z.enum(['OPEN', 'WON', 'LOST']).optional(),
        ownerUserId: z.string().uuid().nullable().optional(),
        expectedCloseAt: z.coerce.date().nullable().optional(),
    })
    .refine((input) => Object.keys(input).length > 0, 'At least one deal field is required')
const crmTaskInputSchema = z
    .object({
        leadId: z.string().uuid().nullable().optional(),
        dealId: z.string().uuid().nullable().optional(),
        contactId: z.string().uuid().nullable().optional(),
        assignedUserId: z.string().uuid().nullable().optional(),
        title: z.string().trim().min(2).max(200),
        description: z.string().trim().max(4_000).nullable().optional(),
        dueAt: z.coerce.date().nullable().optional(),
    })
    .refine(
        (input) => input.leadId || input.dealId || input.contactId,
        'A task must be linked to a lead, deal, or contact'
    )
const crmTaskUpdateSchema = z
    .object({
        status: z.enum(['PENDING', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED']).optional(),
        assignedUserId: z.string().uuid().nullable().optional(),
        dueAt: z.coerce.date().nullable().optional(),
    })
    .refine((input) => Object.keys(input).length > 0, 'At least one task field is required')
const crmNoteInputSchema = z
    .object({
        leadId: z.string().uuid().nullable().optional(),
        dealId: z.string().uuid().nullable().optional(),
        contactId: z.string().uuid().nullable().optional(),
        body: z.string().trim().min(1).max(20_000),
    })
    .refine(
        (input) => input.leadId || input.dealId || input.contactId,
        'A note must be linked to a lead, deal, or contact'
    )
const crmTagInputSchema = z.object({
    name: z.string().trim().min(1).max(64),
    color: z.string().trim().max(32).nullable().optional(),
})
const crmLeadQuerySchema = z.object({
    status: z.enum(['NEW', 'QUALIFIED', 'UNQUALIFIED', 'CONVERTED', 'LOST']).optional(),
    limit: z.coerce.number().int().min(1).max(200).default(50),
})
const billingCheckoutSchema = z.object({
    planKey: z.string().trim().min(2).max(64),
    email: z.string().email(),
    callbackUrl: z.string().url().optional(),
})
const billingVerifySchema = z.object({ reference: z.string().trim().min(3).max(200) })
const onboardingSchema = z.object({ completedSteps: z.array(z.string().trim().min(1).max(64)).max(50) })
const restaurantCategoryInputSchema = z.object({
    name: z.string().trim().min(2).max(120),
    slug: z
        .string()
        .trim()
        .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
        .optional(),
})
const restaurantModifierGroupSchema = z.object({
    name: z.string().trim().min(1).max(80),
    options: z
        .array(
            z.object({ name: z.string().trim().min(1).max(80), priceKobo: z.number().int().min(0).max(2_000_000_000) })
        )
        .min(1)
        .max(50),
})
const restaurantProductInputSchema = z.object({
    categoryId: z.string().uuid().nullable().optional(),
    name: z.string().trim().min(2).max(160),
    slug: z
        .string()
        .trim()
        .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
        .optional(),
    description: z.string().trim().max(2_000).nullable().optional(),
    priceKobo: z.number().int().min(0).max(2_000_000_000),
    modifierGroups: z.array(restaurantModifierGroupSchema).max(20).default([]),
    initialStock: z.number().int().min(0).max(1_000_000).nullable().optional(),
})
const restaurantMenuInputSchema = z.object({
    name: z.string().trim().min(2).max(120),
    slug: z
        .string()
        .trim()
        .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
        .optional(),
})
const restaurantMenuItemInputSchema = z.object({
    productId: z.string().uuid(),
    position: z.number().int().min(0).max(10_000).default(0),
})
const restaurantInventoryInputSchema = z.object({ stockOnHand: z.number().int().min(0).max(1_000_000) })
const restaurantOrderInputSchema = z.object({
    contactId: z.string().uuid().nullable().optional(),
    branchId: z.string().uuid().nullable().optional(),
    conversationId: z.string().uuid().nullable().optional(),
    paymentMethod: z.enum(['CASH', 'PAYSTACK']).default('CASH'),
    deliveryAddress: z.string().trim().max(1_000).optional(),
    deliveryFeeKobo: z.number().int().min(0).max(2_000_000_000).default(0),
    discountCode: z.string().trim().toUpperCase().max(40).optional(),
    notes: z.string().trim().max(2_000).optional(),
    idempotencyKey: z.string().trim().min(8).max(200).optional(),
    items: z
        .array(
            z.object({
                productId: z.string().uuid(),
                quantity: z.number().int().min(1).max(50),
                modifiers: z.array(z.record(z.string(), z.unknown())).max(20).optional(),
            })
        )
        .min(1)
        .max(50),
})
const restaurantOrderStatusSchema = z.object({
    status: z.enum(['PENDING_PAYMENT', 'CONFIRMED', 'PREPARING', 'READY', 'COMPLETED', 'CANCELLED']),
    note: z.string().trim().max(500).optional(),
})
const restaurantOrderQuerySchema = z.object({
    status: z
        .enum(['DRAFT', 'PENDING_PAYMENT', 'CONFIRMED', 'PREPARING', 'READY', 'COMPLETED', 'CANCELLED'])
        .optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
})
const restaurantDiscountInputSchema = z.object({
    code: z
        .string()
        .trim()
        .regex(/^[A-Za-z0-9_-]{2,40}$/)
        .transform((value) => value.toUpperCase()),
    type: z.enum(['PERCENTAGE', 'FIXED']).default('PERCENTAGE'),
    value: z.number().int().min(1).max(2_000_000_000),
    minimumSubtotalKobo: z.number().int().min(0).max(2_000_000_000).default(0),
    maxUses: z.number().int().min(1).max(1_000_000).nullable().optional(),
    startsAt: z.coerce.date().nullable().optional(),
    endsAt: z.coerce.date().nullable().optional(),
})
const restaurantDeliveryInputSchema = z.object({
    status: z.enum(['NOT_REQUIRED', 'PENDING', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED']),
    address: z.string().trim().max(1_000).nullable().optional(),
    provider: z.string().trim().max(120).nullable().optional(),
    trackingCode: z.string().trim().max(200).nullable().optional(),
})
const restaurantCartItemInputSchema = z.object({
    productId: z.string().uuid(),
    quantity: z.number().int().min(1).max(50),
    modifiers: z.array(z.record(z.string(), z.unknown())).max(20).optional(),
})
const restaurantCartUpdateSchema = z.object({
    deliveryAddress: z.string().trim().max(1_000).nullable().optional(),
    deliveryFeeKobo: z.number().int().min(0).max(2_000_000_000).optional(),
    discountCode: z.string().trim().toUpperCase().max(40).nullable().optional(),
})
const restaurantCartCheckoutSchema = z.object({
    paymentMethod: z.enum(['CASH', 'PAYSTACK']).default('CASH'),
    idempotencyKey: z.string().trim().min(8).max(200).optional(),
    notes: z.string().trim().max(2_000).optional(),
})

export function createApiApp(database: PrismaClient = getDatabase()): FastifyInstance {
    const app = Fastify({ logger: true })
    const env = loadServerEnv()
    const ai = new AIProviderRouter([
        new NvidiaNimProvider({
            baseUrl: env.NVIDIA_NIM_BASE_URL,
            apiKey: env.NVIDIA_NIM_API_KEY ?? '',
            model: env.NVIDIA_NIM_MODEL,
        }),
    ])
    const inboundQueue = env.NODE_ENV === 'test' ? undefined : createInboundMessageQueue(env.REDIS_URL)

    app.removeContentTypeParser('application/json')
    app.addContentTypeParser('application/json', { parseAs: 'string' }, (request, body, done) => {
        ;(request as { rawBody?: string }).rawBody = body as string
        try {
            done(null, JSON.parse(body as string))
        } catch {
            done(new Error('Invalid JSON payload'))
        }
    })
    app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string' }, (_request, body, done) => {
        done(null, Object.fromEntries(new URLSearchParams(body as string).entries()))
    })

    app.addHook('onClose', async () => {
        await inboundQueue?.close()
    })

    app.addHook('onRequest', async (request, reply) => {
        reply
            .header('Access-Control-Allow-Origin', env.WEB_ORIGIN)
            .header('Access-Control-Allow-Credentials', 'true')
            .header('Access-Control-Allow-Headers', 'content-type, authorization, x-organization-id')
            .header('Access-Control-Allow-Methods', 'DELETE,GET,POST,PATCH,PUT,OPTIONS')
            .header('x-request-id', request.id)
            .header('x-content-type-options', 'nosniff')
            .header('x-frame-options', 'DENY')
            .header('referrer-policy', 'strict-origin-when-cross-origin')
            .header('permissions-policy', 'camera=(), microphone=(), geolocation=()')
            .header('cross-origin-opener-policy', 'same-origin')
            .header('cross-origin-resource-policy', 'same-site')
            .header('x-permitted-cross-domain-policies', 'none')
            // The API only ever returns JSON, so nothing may be loaded or executed
            // from its responses. The web app ships its own policy in next.config.
            .header(
                'content-security-policy',
                "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
            )
        if (env.NODE_ENV === 'production')
            reply.header('strict-transport-security', 'max-age=31536000; includeSubDomains')
        const path = request.url.split('?')[0]
        if (request.method === 'OPTIONS') await reply.code(204).send()
        if (
            request.method !== 'OPTIONS' &&
            !['/health', '/ready'].includes(path) &&
            !(await allowRateLimit(`http:${request.ip}`, 300, 60))
        )
            throw new TenantContextError(429, 'Too many requests')
    })

    app.get('/health', async () => ({ status: 'ok' }))

    app.get('/ready', async (_request, reply) => {
        try {
            await database.$queryRaw`SELECT 1 AS ok`
            if (inboundQueue) await inboundQueue.queue.getJobCounts('waiting')
            return { status: 'ready', checks: { database: 'ok', queue: inboundQueue ? 'ok' : 'disabled' } }
        } catch {
            return reply.code(503).send({
                status: 'not_ready',
                checks: { database: 'degraded', queue: inboundQueue ? 'degraded' : 'disabled' },
            })
        }
    })

    app.get(
        '/api/v1/admin/organizations',
        { preHandler: createAuthenticatedUserMiddleware(database) },
        async (request) => {
            await requireSuperAdmin(database, request.authUserId)
            return database.organization.findMany({
                select: {
                    id: true,
                    name: true,
                    slug: true,
                    createdAt: true,
                    _count: { select: { memberships: true, conversations: true, helpdeskTickets: true } },
                },
                orderBy: { createdAt: 'desc' },
            })
        }
    )

    app.get(
        '/api/v1/admin/observability',
        { preHandler: createAuthenticatedUserMiddleware(database) },
        async (request) => {
            await requireSuperAdmin(database, request.authUserId)
            const [databaseHealth, organizations, conversations, openTickets, failedMessages, failedWebhooks] =
                await Promise.all([
                    database.$queryRaw`SELECT 1 AS ok`,
                    database.organization.count(),
                    database.conversation.count({ where: { status: { in: ['ACTIVE', 'HANDED_OFF'] } } }),
                    database.helpdeskTicket.count({
                        where: { status: { notIn: ['RESOLVED', 'CLOSED', 'CANCELLED'] } },
                    }),
                    database.message.count({ where: { status: 'FAILED' } }),
                    database.webhookDelivery.count({ where: { processedAt: null } }),
                ])
            const queue = inboundQueue
                ? await inboundQueue.queue.getJobCounts('waiting', 'active', 'completed', 'failed', 'delayed')
                : {}
            return {
                database: databaseHealth ? 'ok' : 'degraded',
                organizations,
                activeConversations: conversations,
                openTickets,
                failedMessages,
                failedWebhooks,
                queues: { inbound: queue },
                providers: {
                    twilio: Boolean(env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN),
                    nvidiaNim: Boolean(env.NVIDIA_NIM_API_KEY),
                },
            }
        }
    )

    app.get<{ Querystring: { organizationId?: string; limit?: string } }>(
        '/api/v1/admin/audit-logs',
        { preHandler: createAuthenticatedUserMiddleware(database) },
        async (request) => {
            await requireSuperAdmin(database, request.authUserId)
            const limit = Math.min(Math.max(Number(request.query.limit ?? 100), 1), 500)
            return database.auditLog.findMany({
                where: request.query.organizationId ? { organizationId: request.query.organizationId } : {},
                orderBy: { createdAt: 'desc' },
                take: limit,
            })
        }
    )

    app.get<{ Params: { organizationId: string } }>(
        '/api/v1/organizations/:organizationId/receptionist/services',
        { preHandler: createTenantContextMiddleware(database) },
        async (request) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'receptionist.booking.use')
            return database.receptionistService.findMany({
                where: { organizationId: context.organizationId },
                include: { staff: { include: { staff: true } } },
                orderBy: { name: 'asc' },
            })
        }
    )

    app.post<{ Params: { organizationId: string } }>(
        '/api/v1/organizations/:organizationId/receptionist/services',
        { preHandler: createTenantContextMiddleware(database) },
        async (request, reply) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'receptionist.booking.use')
            const input = receptionistServiceInputSchema.parse(request.body)
            const service = await database.receptionistService.create({
                data: {
                    organizationId: context.organizationId,
                    name: input.name,
                    slug: input.slug ?? toSlug(input.name),
                    description: input.description,
                    durationMinutes: input.durationMinutes,
                    priceKobo: input.priceKobo,
                    depositRequired: input.depositRequired,
                    depositAmountKobo: input.depositAmountKobo ?? null,
                    staff: { create: input.staffIds.map((staffId) => ({ staffId })) },
                },
                include: { staff: true },
            })
            await writeAudit(database, context, 'receptionist.service.created', 'ReceptionistService', service.id)
            return reply.code(201).send(service)
        }
    )

    app.patch<{ Params: { organizationId: string; serviceId: string } }>(
        '/api/v1/organizations/:organizationId/receptionist/services/:serviceId',
        { preHandler: createTenantContextMiddleware(database) },
        async (request) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'receptionist.booking.use')
            const input = receptionistServiceInputSchema.partial().parse(request.body)
            const existing = await database.receptionistService.findFirst({
                where: { id: request.params.serviceId, organizationId: context.organizationId },
                select: { id: true },
            })
            if (!existing) throw new TenantContextError(404, 'Service not found')
            const { staffIds, ...serviceInput } = input
            const service = await database.receptionistService.update({
                where: { id: existing.id },
                data: {
                    ...serviceInput,
                    ...(staffIds
                        ? { staff: { deleteMany: {}, create: staffIds.map((staffId) => ({ staffId })) } }
                        : {}),
                },
                include: { staff: true },
            })
            await writeAudit(database, context, 'receptionist.service.updated', 'ReceptionistService', service.id)
            return service
        }
    )

    app.get<{ Params: { organizationId: string } }>(
        '/api/v1/organizations/:organizationId/receptionist/staff',
        { preHandler: createTenantContextMiddleware(database) },
        async (request) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'receptionist.booking.use')
            return database.receptionistStaff.findMany({
                where: { organizationId: context.organizationId },
                include: { services: true, schedules: true },
                orderBy: { displayName: 'asc' },
            })
        }
    )

    app.post<{ Params: { organizationId: string } }>(
        '/api/v1/organizations/:organizationId/receptionist/staff',
        { preHandler: createTenantContextMiddleware(database) },
        async (request, reply) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'receptionist.booking.use')
            const input = receptionistStaffInputSchema.parse(request.body)
            const staff = await database.receptionistStaff.create({
                data: {
                    organizationId: context.organizationId,
                    displayName: input.displayName,
                    email: input.email,
                    userId: input.userId ?? null,
                    services: { create: input.serviceIds.map((serviceId) => ({ serviceId })) },
                },
                include: { services: true },
            })
            await writeAudit(database, context, 'receptionist.staff.created', 'ReceptionistStaff', staff.id)
            return reply.code(201).send(staff)
        }
    )

    app.post<{ Params: { organizationId: string; staffId: string } }>(
        '/api/v1/organizations/:organizationId/receptionist/staff/:staffId/schedules',
        { preHandler: createTenantContextMiddleware(database) },
        async (request, reply) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'receptionist.booking.use')
            const input = receptionistScheduleInputSchema.parse(request.body)
            const staff = await database.receptionistStaff.findFirst({
                where: { id: request.params.staffId, organizationId: context.organizationId },
                select: { id: true },
            })
            if (!staff) throw new TenantContextError(404, 'Staff member not found')
            const schedule = await database.receptionistStaffSchedule.create({
                data: { organizationId: context.organizationId, staffId: staff.id, ...input },
            })
            await writeAudit(
                database,
                context,
                'receptionist.schedule.created',
                'ReceptionistStaffSchedule',
                schedule.id
            )
            return reply.code(201).send(schedule)
        }
    )

    app.get<{ Params: { organizationId: string }; Querystring: { serviceId: string; date: string; staffId?: string } }>(
        '/api/v1/organizations/:organizationId/receptionist/availability',
        { preHandler: createTenantContextMiddleware(database) },
        async (request) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'receptionist.booking.use')
            return listAvailability(database, {
                organizationId: context.organizationId,
                ...receptionistAvailabilityQuerySchema.parse(request.query),
            })
        }
    )

    app.post<{ Params: { organizationId: string } }>(
        '/api/v1/organizations/:organizationId/receptionist/appointments',
        { preHandler: createTenantContextMiddleware(database) },
        async (request, reply) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'receptionist.booking.use')
            const input = receptionistAppointmentInputSchema.parse(request.body)
            const appointment = await createAppointment(database, {
                organizationId: context.organizationId,
                ...input,
                branchId: input.branchId ?? undefined,
                conversationId: input.conversationId ?? undefined,
                idempotencyKey: headerValue(request.headers['idempotency-key']),
            })
            return reply.code(201).send(appointment)
        }
    )

    app.get<{ Params: { organizationId: string }; Querystring: { from?: string; to?: string } }>(
        '/api/v1/organizations/:organizationId/receptionist/appointments',
        { preHandler: createTenantContextMiddleware(database) },
        async (request) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'receptionist.booking.use')
            const query = receptionistDashboardQuerySchema.parse(request.query)
            const from = query.from ?? new Date()
            const to = query.to ?? new Date(from.getTime() + 31 * 24 * 60 * 60_000)
            if (from >= to) throw new TenantContextError(400, 'Appointment dashboard start must be before end')
            return listAppointmentDashboard(database, context.organizationId, from, to)
        }
    )

    app.patch<{ Params: { organizationId: string; appointmentId: string } }>(
        '/api/v1/organizations/:organizationId/receptionist/appointments/:appointmentId/cancel',
        { preHandler: createTenantContextMiddleware(database) },
        async (request) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'receptionist.booking.use')
            const reason = z.object({ reason: z.string().trim().max(500).optional() }).parse(request.body ?? {})
            return cancelAppointment(database, context.organizationId, request.params.appointmentId, reason.reason)
        }
    )

    app.post<{ Params: { organizationId: string; appointmentId: string } }>(
        '/api/v1/organizations/:organizationId/receptionist/appointments/:appointmentId/deposit',
        { preHandler: createTenantContextMiddleware(database) },
        async (request) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'receptionist.booking.use')
            if (!env.PAYSTACK_SECRET_KEY) throw new TenantContextError(503, 'Paystack deposits are not configured')
            const input = receptionistDepositInputSchema.parse(request.body)
            const appointment = await database.receptionistAppointment.findFirst({
                where: { id: request.params.appointmentId, organizationId: context.organizationId },
                include: { deposit: true, service: { select: { name: true } } },
            })
            if (!appointment?.deposit || appointment.deposit.status !== 'PENDING')
                throw new TenantContextError(400, 'This appointment has no pending deposit')
            if (appointment.deposit.paymentUrl && appointment.deposit.reference)
                return {
                    paymentUrl: appointment.deposit.paymentUrl,
                    reference: appointment.deposit.reference,
                    status: appointment.deposit.status,
                }
            const payment = await initializePaystackDeposit({
                secretKey: env.PAYSTACK_SECRET_KEY,
                baseUrl: env.PAYSTACK_BASE_URL,
                amountKobo: appointment.deposit.amountKobo,
                email: input.email,
                reference: `nuvrenta-${appointment.id}-${Date.now()}`,
                metadata: {
                    organizationId: context.organizationId,
                    appointmentId: appointment.id,
                    service: appointment.service.name,
                },
                callbackUrl: input.callbackUrl,
            })
            await database.$transaction([
                database.receptionistDeposit.update({
                    where: { appointmentId: appointment.id },
                    data: { provider: 'paystack', paymentUrl: payment.authorizationUrl, reference: payment.reference },
                }),
                database.auditLog.create({
                    data: {
                        organizationId: context.organizationId,
                        actorUserId: context.userId,
                        action: 'appointment.deposit.initialized',
                        entityType: 'ReceptionistAppointment',
                        entityId: appointment.id,
                        metadata: { provider: 'paystack', reference: payment.reference },
                    },
                }),
            ])
            return { paymentUrl: payment.authorizationUrl, reference: payment.reference, status: 'PENDING' }
        }
    )

    app.post<{ Params: { organizationId: string; appointmentId: string } }>(
        '/api/v1/organizations/:organizationId/receptionist/appointments/:appointmentId/deposit/verify',
        { preHandler: createTenantContextMiddleware(database) },
        async (request) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'receptionist.booking.use')
            if (!env.PAYSTACK_SECRET_KEY) throw new TenantContextError(503, 'Paystack deposits are not configured')
            const input = receptionistDepositVerifySchema.parse(request.body ?? {})
            const appointment = await database.receptionistAppointment.findFirst({
                where: { id: request.params.appointmentId, organizationId: context.organizationId },
                include: { deposit: true },
            })
            if (!appointment?.deposit?.reference)
                throw new TenantContextError(400, 'No Paystack transaction exists for this appointment')
            const reference = input.reference ?? appointment.deposit.reference
            if (reference !== appointment.deposit.reference)
                throw new TenantContextError(400, 'The payment reference does not match this appointment')
            const payment = await verifyPaystackDeposit({
                secretKey: env.PAYSTACK_SECRET_KEY,
                baseUrl: env.PAYSTACK_BASE_URL,
                reference,
            })
            if (payment.status !== 'success') return { status: payment.status, paid: false }
            if (payment.amountKobo !== appointment.deposit.amountKobo)
                throw new TenantContextError(400, 'The verified payment amount does not match the required deposit')
            await database.$transaction([
                database.receptionistDeposit.update({
                    where: { appointmentId: appointment.id },
                    data: { status: 'PAID', paidAt: new Date() },
                }),
                database.receptionistAppointment.update({
                    where: { id: appointment.id },
                    data: { status: 'CONFIRMED', depositStatus: 'PAID' },
                }),
                database.auditLog.create({
                    data: {
                        organizationId: context.organizationId,
                        actorUserId: context.userId,
                        action: 'appointment.deposit.paid',
                        entityType: 'ReceptionistAppointment',
                        entityId: appointment.id,
                        metadata: { provider: 'paystack', reference },
                    },
                }),
            ])
            return { status: payment.status, paid: true }
        }
    )

    app.get<{ Params: { organizationId: string } }>(
        '/api/v1/organizations/:organizationId/billing',
        { preHandler: createTenantContextMiddleware(database) },
        async (request) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'billing.read')
            return {
                snapshot: await getBillingSnapshot(database, context.organizationId),
                plans: await database.billingPlan.findMany({
                    where: { isActive: true },
                    orderBy: { monthlyPriceKobo: 'asc' },
                }),
            }
        }
    )

    app.post<{ Params: { organizationId: string } }>(
        '/api/v1/organizations/:organizationId/billing/trial',
        { preHandler: createTenantContextMiddleware(database) },
        async (request, reply) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'billing.manage')
            const subscription = await ensureOrganizationBilling(database, context.organizationId)
            await writeAudit(database, context, 'billing.trial.started', 'OrganizationSubscription', subscription.id)
            return reply.code(201).send(subscription)
        }
    )

    app.post<{ Params: { organizationId: string } }>(
        '/api/v1/organizations/:organizationId/billing/checkout',
        { preHandler: createTenantContextMiddleware(database) },
        async (request) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'billing.manage')
            if (!env.PAYSTACK_SECRET_KEY) throw new TenantContextError(503, 'Paystack billing is not configured')
            const input = billingCheckoutSchema.parse(request.body)
            const plan = await database.billingPlan.findFirst({ where: { key: input.planKey, isActive: true } })
            const subscription = await database.organizationSubscription.findUnique({
                where: { organizationId: context.organizationId },
            })
            if (!plan || !subscription || subscription.planId !== plan.id)
                throw new TenantContextError(404, 'The selected billing plan is not active for this organization')
            if (plan.monthlyPriceKobo <= 0 && !plan.providerPlanCode)
                throw new TenantContextError(400, 'This plan has no Paystack price configured yet')
            const reference = `nuvrenta-${context.organizationId.slice(0, 8)}-${Date.now()}-${randomUUID().slice(0, 8)}`
            const payment = await initializePaystackSubscription({
                secretKey: env.PAYSTACK_SECRET_KEY,
                baseUrl: env.PAYSTACK_BASE_URL,
                amountKobo: plan.monthlyPriceKobo,
                email: input.email,
                reference,
                planCode: plan.providerPlanCode ?? undefined,
                metadata: {
                    organizationId: context.organizationId,
                    subscriptionId: subscription.id,
                    planKey: plan.key,
                },
                callbackUrl: input.callbackUrl,
            })
            await database.billingTransaction.create({
                data: {
                    organizationId: context.organizationId,
                    subscriptionId: subscription.id,
                    reference: payment.reference,
                    amountKobo: plan.monthlyPriceKobo,
                    paymentUrl: payment.authorizationUrl,
                    metadata: { planKey: plan.key },
                },
            })
            await writeAudit(database, context, 'billing.checkout.initialized', 'BillingTransaction', payment.reference)
            return { paymentUrl: payment.authorizationUrl, reference: payment.reference, plan: plan.key }
        }
    )

    app.post<{ Params: { organizationId: string } }>(
        '/api/v1/organizations/:organizationId/billing/verify',
        { preHandler: createTenantContextMiddleware(database) },
        async (request) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'billing.manage')
            if (!env.PAYSTACK_SECRET_KEY) throw new TenantContextError(503, 'Paystack billing is not configured')
            const input = billingVerifySchema.parse(request.body)
            const transaction = await database.billingTransaction.findFirst({
                where: { organizationId: context.organizationId, reference: input.reference },
                include: { subscription: { include: { plan: true } } },
            })
            if (!transaction) throw new TenantContextError(404, 'Billing transaction not found')
            const payment = await verifyPaystackTransaction({
                secretKey: env.PAYSTACK_SECRET_KEY,
                baseUrl: env.PAYSTACK_BASE_URL,
                reference: transaction.reference,
            })
            if (payment.amountKobo !== transaction.amountKobo)
                throw new TenantContextError(400, 'The payment amount does not match the selected plan')
            if (payment.status !== 'success') return { paid: false, status: payment.status }
            await database.$transaction([
                database.billingTransaction.update({
                    where: { id: transaction.id },
                    data: { status: 'SUCCESS', paidAt: new Date() },
                }),
                database.organizationSubscription.update({
                    where: { organizationId: context.organizationId },
                    data: {
                        status: 'ACTIVE',
                        currentPeriodStart: new Date(),
                        currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000),
                        trialEndsAt: null,
                        canceledAt: null,
                        provider: 'paystack',
                    },
                }),
                database.auditLog.create({
                    data: {
                        organizationId: context.organizationId,
                        actorUserId: context.userId,
                        action: 'billing.payment.succeeded',
                        entityType: 'BillingTransaction',
                        entityId: transaction.id,
                        metadata: { reference: transaction.reference },
                    },
                }),
            ])
            return { paid: true, status: payment.status }
        }
    )

    app.post('/webhooks/paystack', async (request, reply) => {
        if (!env.PAYSTACK_SECRET_KEY)
            throw new TenantContextError(503, 'Paystack webhook verification is not configured')
        const rawBody = (request as { rawBody?: string }).rawBody ?? JSON.stringify(request.body)
        if (
            !verifyPaystackWebhook(
                rawBody,
                headerValue(request.headers['x-paystack-signature']),
                env.PAYSTACK_SECRET_KEY
            )
        )
            throw new TenantContextError(401, 'Invalid Paystack webhook signature')
        const payload = request.body as {
            event?: string
            data?: { reference?: string; amount?: number; status?: string }
        }
        if (payload.event !== 'charge.success' || !payload.data?.reference)
            return reply.code(200).send({ received: true })
        const transaction = await database.billingTransaction.findUnique({
            where: { reference: payload.data.reference },
        })
        if (!transaction || transaction.status === 'SUCCESS') return reply.code(200).send({ received: true })
        if (payload.data.amount !== transaction.amountKobo)
            throw new TenantContextError(400, 'Paystack webhook amount mismatch')
        await database.$transaction([
            database.billingTransaction.update({
                where: { id: transaction.id },
                data: { status: 'SUCCESS', paidAt: new Date() },
            }),
            database.organizationSubscription.update({
                where: { id: transaction.subscriptionId },
                data: {
                    status: 'ACTIVE',
                    currentPeriodStart: new Date(),
                    currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000),
                    trialEndsAt: null,
                    canceledAt: null,
                    provider: 'paystack',
                },
            }),
            database.auditLog.create({
                data: {
                    organizationId: transaction.organizationId,
                    action: 'billing.webhook.succeeded',
                    entityType: 'BillingTransaction',
                    entityId: transaction.id,
                    metadata: { reference: transaction.reference },
                },
            }),
        ])
        return reply.code(200).send({ received: true })
    })

    app.get<{ Params: { organizationId: string } }>(
        '/api/v1/organizations/:organizationId/onboarding',
        { preHandler: createTenantContextMiddleware(database) },
        async (request) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'organizations.read')
            return database.onboardingState.findUnique({ where: { organizationId: context.organizationId } })
        }
    )

    app.patch<{ Params: { organizationId: string } }>(
        '/api/v1/organizations/:organizationId/onboarding',
        { preHandler: createTenantContextMiddleware(database) },
        async (request) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'organizations.manage')
            const input = onboardingSchema.parse(request.body)
            const state = await updateOnboarding(database, context.organizationId, input.completedSteps)
            await writeAudit(database, context, 'onboarding.updated', 'OnboardingState', state.id)
            return state
        }
    )

    app.get<{ Params: { organizationId: string } }>(
        '/api/v1/organizations/:organizationId/restaurant/catalog',
        { preHandler: createTenantContextMiddleware(database) },
        async (request) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'restaurant.read')
            const [categories, products, menus] = await Promise.all([
                database.restaurantCategory.findMany({
                    where: { organizationId: context.organizationId, isActive: true },
                    orderBy: { name: 'asc' },
                }),
                database.restaurantProduct.findMany({
                    where: { organizationId: context.organizationId, isAvailable: true },
                    include: { category: true, inventory: true },
                    orderBy: { name: 'asc' },
                }),
                database.restaurantMenu.findMany({
                    where: { organizationId: context.organizationId, isActive: true },
                    include: {
                        items: {
                            orderBy: { position: 'asc' },
                            include: { product: { include: { category: true, inventory: true } } },
                        },
                    },
                    orderBy: { name: 'asc' },
                }),
            ])
            return { categories, products, menus }
        }
    )

    app.post<{ Params: { organizationId: string } }>(
        '/api/v1/organizations/:organizationId/restaurant/categories',
        { preHandler: createTenantContextMiddleware(database) },
        async (request, reply) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'restaurant.manage')
            const input = restaurantCategoryInputSchema.parse(request.body)
            const category = await database.restaurantCategory.create({
                data: {
                    organizationId: context.organizationId,
                    name: input.name,
                    slug: input.slug ?? toSlug(input.name),
                },
            })
            await writeAudit(database, context, 'restaurant.category.created', 'RestaurantCategory', category.id)
            return reply.code(201).send(category)
        }
    )

    app.post<{ Params: { organizationId: string } }>(
        '/api/v1/organizations/:organizationId/restaurant/products',
        { preHandler: createTenantContextMiddleware(database) },
        async (request, reply) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'restaurant.manage')
            const input = restaurantProductInputSchema.parse(request.body)
            if (
                input.categoryId &&
                !(await database.restaurantCategory.findFirst({
                    where: { id: input.categoryId, organizationId: context.organizationId },
                    select: { id: true },
                }))
            )
                throw new TenantContextError(404, 'Restaurant category not found')
            const product = await database.$transaction(async (transaction) => {
                const created = await transaction.restaurantProduct.create({
                    data: {
                        organizationId: context.organizationId,
                        categoryId: input.categoryId ?? null,
                        name: input.name,
                        slug: input.slug ?? toSlug(input.name),
                        description: input.description ?? null,
                        priceKobo: input.priceKobo,
                        modifierGroups: input.modifierGroups,
                        ...(input.initialStock !== null && input.initialStock !== undefined
                            ? {
                                  inventory: {
                                      create: {
                                          organizationId: context.organizationId,
                                          stockOnHand: input.initialStock,
                                      },
                                  },
                              }
                            : {}),
                    },
                    include: { category: true, inventory: true },
                })
                await transaction.auditLog.create({
                    data: {
                        organizationId: context.organizationId,
                        actorUserId: context.userId,
                        action: 'restaurant.product.created',
                        entityType: 'RestaurantProduct',
                        entityId: created.id,
                        metadata: { priceKobo: created.priceKobo },
                    },
                })
                return created
            })
            return reply.code(201).send(product)
        }
    )

    app.patch<{ Params: { organizationId: string; productId: string } }>(
        '/api/v1/organizations/:organizationId/restaurant/products/:productId/inventory',
        { preHandler: createTenantContextMiddleware(database) },
        async (request) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'restaurant.manage')
            const input = restaurantInventoryInputSchema.parse(request.body)
            const product = await database.restaurantProduct.findFirst({
                where: { id: request.params.productId, organizationId: context.organizationId },
                select: { id: true },
            })
            if (!product) throw new TenantContextError(404, 'Restaurant product not found')
            const inventory = await database.restaurantInventoryItem.upsert({
                where: { productId: product.id },
                update: { stockOnHand: input.stockOnHand },
                create: {
                    organizationId: context.organizationId,
                    productId: product.id,
                    stockOnHand: input.stockOnHand,
                },
            })
            await writeAudit(database, context, 'restaurant.inventory.updated', 'RestaurantInventoryItem', inventory.id)
            return inventory
        }
    )

    app.post<{ Params: { organizationId: string } }>(
        '/api/v1/organizations/:organizationId/restaurant/menus',
        { preHandler: createTenantContextMiddleware(database) },
        async (request, reply) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'restaurant.manage')
            const input = restaurantMenuInputSchema.parse(request.body)
            const menu = await database.restaurantMenu.create({
                data: {
                    organizationId: context.organizationId,
                    name: input.name,
                    slug: input.slug ?? toSlug(input.name),
                },
            })
            await writeAudit(database, context, 'restaurant.menu.created', 'RestaurantMenu', menu.id)
            return reply.code(201).send(menu)
        }
    )

    app.post<{ Params: { organizationId: string; menuId: string } }>(
        '/api/v1/organizations/:organizationId/restaurant/menus/:menuId/items',
        { preHandler: createTenantContextMiddleware(database) },
        async (request, reply) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'restaurant.manage')
            const input = restaurantMenuItemInputSchema.parse(request.body)
            const [menu, product] = await Promise.all([
                database.restaurantMenu.findFirst({
                    where: { id: request.params.menuId, organizationId: context.organizationId },
                    select: { id: true },
                }),
                database.restaurantProduct.findFirst({
                    where: { id: input.productId, organizationId: context.organizationId },
                    select: { id: true },
                }),
            ])
            if (!menu || !product) throw new TenantContextError(404, 'Restaurant menu or product not found')
            const item = await database.restaurantMenuItem.create({
                data: { menuId: menu.id, productId: product.id, position: input.position },
                include: { product: true },
            })
            await writeAudit(database, context, 'restaurant.menu_item.created', 'RestaurantMenuItem', item.id)
            return reply.code(201).send(item)
        }
    )

    app.get<{ Params: { organizationId: string } }>(
        '/api/v1/organizations/:organizationId/restaurant/discounts',
        { preHandler: createTenantContextMiddleware(database) },
        async (request) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'restaurant.read')
            return database.restaurantDiscount.findMany({
                where: { organizationId: context.organizationId },
                orderBy: { createdAt: 'desc' },
            })
        }
    )

    app.post<{ Params: { organizationId: string } }>(
        '/api/v1/organizations/:organizationId/restaurant/discounts',
        { preHandler: createTenantContextMiddleware(database) },
        async (request, reply) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'restaurant.manage')
            const input = restaurantDiscountInputSchema.parse(request.body)
            if (input.type === 'PERCENTAGE' && input.value > 100)
                throw new TenantContextError(400, 'Percentage discounts cannot exceed 100')
            const discount = await database.restaurantDiscount.create({
                data: { organizationId: context.organizationId, ...input },
            })
            await writeAudit(database, context, 'restaurant.discount.created', 'RestaurantDiscount', discount.id)
            return reply.code(201).send(discount)
        }
    )

    app.get<{ Params: { organizationId: string; conversationId: string } }>(
        '/api/v1/organizations/:organizationId/restaurant/carts/:conversationId',
        { preHandler: createTenantContextMiddleware(database) },
        async (request) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'restaurant.read')
            return getRestaurantCart(database, context.organizationId, request.params.conversationId)
        }
    )

    app.post<{ Params: { organizationId: string; conversationId: string } }>(
        '/api/v1/organizations/:organizationId/restaurant/carts/:conversationId/items',
        { preHandler: createTenantContextMiddleware(database) },
        async (request) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'restaurant.orders.manage')
            const conversation = await database.conversation.findFirst({
                where: { id: request.params.conversationId, organizationId: context.organizationId },
                select: { contactId: true },
            })
            if (!conversation) throw new TenantContextError(404, 'Conversation not found')
            const input = restaurantCartItemInputSchema.parse(request.body)
            return addRestaurantCartItem(database, {
                organizationId: context.organizationId,
                contactId: conversation.contactId,
                conversationId: request.params.conversationId,
                ...input,
            })
        }
    )

    app.patch<{ Params: { organizationId: string; conversationId: string } }>(
        '/api/v1/organizations/:organizationId/restaurant/carts/:conversationId',
        { preHandler: createTenantContextMiddleware(database) },
        async (request) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'restaurant.orders.manage')
            return updateRestaurantCart(
                database,
                context.organizationId,
                request.params.conversationId,
                restaurantCartUpdateSchema.parse(request.body)
            )
        }
    )

    app.delete<{ Params: { organizationId: string; conversationId: string; productId: string } }>(
        '/api/v1/organizations/:organizationId/restaurant/carts/:conversationId/items/:productId',
        { preHandler: createTenantContextMiddleware(database) },
        async (request) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'restaurant.orders.manage')
            return removeRestaurantCartItem(
                database,
                context.organizationId,
                request.params.conversationId,
                request.params.productId
            )
        }
    )

    app.post<{ Params: { organizationId: string; conversationId: string } }>(
        '/api/v1/organizations/:organizationId/restaurant/carts/:conversationId/checkout',
        { preHandler: createTenantContextMiddleware(database) },
        async (request) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'restaurant.orders.manage')
            const conversation = await database.conversation.findFirst({
                where: { id: request.params.conversationId, organizationId: context.organizationId },
                select: { contactId: true },
            })
            if (!conversation) throw new TenantContextError(404, 'Conversation not found')
            const input = restaurantCartCheckoutSchema.parse(request.body)
            return checkoutRestaurantCart(database, {
                organizationId: context.organizationId,
                contactId: conversation.contactId,
                conversationId: request.params.conversationId,
                ...input,
            })
        }
    )

    app.get<{ Params: { organizationId: string }; Querystring: { status?: string; limit?: string } }>(
        '/api/v1/organizations/:organizationId/restaurant/orders',
        { preHandler: createTenantContextMiddleware(database) },
        async (request) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'restaurant.read')
            const query = restaurantOrderQuerySchema.parse(request.query)
            return database.restaurantOrder.findMany({
                where: { organizationId: context.organizationId, status: query.status },
                include: {
                    items: true,
                    payments: true,
                    delivery: true,
                    statusEvents: { orderBy: { createdAt: 'asc' } },
                    contact: { select: { id: true, name: true, externalId: true, phone: true } },
                },
                orderBy: { createdAt: 'desc' },
                take: query.limit,
            })
        }
    )

    app.post<{ Params: { organizationId: string } }>(
        '/api/v1/organizations/:organizationId/restaurant/orders',
        { preHandler: createTenantContextMiddleware(database) },
        async (request, reply) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'restaurant.orders.manage')
            const input = restaurantOrderInputSchema.parse(request.body)
            const order = await createRestaurantOrder(database, {
                organizationId: context.organizationId,
                ...input,
                contactId: input.contactId ?? undefined,
                branchId: input.branchId ?? undefined,
                conversationId: input.conversationId ?? undefined,
            })
            return reply.code(201).send(order)
        }
    )

    app.patch<{ Params: { organizationId: string; orderId: string } }>(
        '/api/v1/organizations/:organizationId/restaurant/orders/:orderId/status',
        { preHandler: createTenantContextMiddleware(database) },
        async (request) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'restaurant.orders.manage')
            const input = restaurantOrderStatusSchema.parse(request.body)
            return updateRestaurantOrderStatus(
                database,
                context.organizationId,
                request.params.orderId,
                input.status,
                input.note
            )
        }
    )

    app.patch<{ Params: { organizationId: string; orderId: string } }>(
        '/api/v1/organizations/:organizationId/restaurant/orders/:orderId/delivery',
        { preHandler: createTenantContextMiddleware(database) },
        async (request) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'restaurant.orders.manage')
            return updateRestaurantDelivery(
                database,
                context.organizationId,
                request.params.orderId,
                restaurantDeliveryInputSchema.parse(request.body)
            )
        }
    )

    app.get<{ Params: { organizationId: string } }>(
        '/api/v1/organizations/:organizationId/restaurant/analytics',
        { preHandler: createTenantContextMiddleware(database) },
        async (request) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'restaurant.read')
            return getRestaurantAnalytics(database, context.organizationId)
        }
    )

    app.get<{ Params: { organizationId: string } }>(
        '/api/v1/organizations/:organizationId/crm/pipelines',
        { preHandler: createTenantContextMiddleware(database) },
        async (request) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'crm.read')
            return database.crmPipeline.findMany({
                where: { organizationId: context.organizationId },
                include: { stages: { orderBy: { position: 'asc' } } },
                orderBy: { name: 'asc' },
            })
        }
    )

    app.post<{ Params: { organizationId: string } }>(
        '/api/v1/organizations/:organizationId/crm/pipelines',
        { preHandler: createTenantContextMiddleware(database) },
        async (request, reply) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'crm.manage')
            const input = crmPipelineInputSchema.parse(request.body)
            const pipeline = await database.$transaction(async (transaction) => {
                const created = await transaction.crmPipeline.create({
                    data: {
                        organizationId: context.organizationId,
                        name: input.name,
                        slug: input.slug ?? toSlug(input.name),
                    },
                })
                await transaction.crmPipelineStage.createMany({
                    data: ['New', 'Qualified', 'Proposal', 'Negotiation', 'Won', 'Lost'].map((name, position) => ({
                        pipelineId: created.id,
                        name,
                        slug: toSlug(name),
                        position,
                    })),
                })
                return transaction.crmPipeline.findUniqueOrThrow({
                    where: { id: created.id },
                    include: { stages: { orderBy: { position: 'asc' } } },
                })
            })
            await writeAudit(database, context, 'crm.pipeline.created', 'CrmPipeline', pipeline.id)
            return reply.code(201).send(pipeline)
        }
    )

    app.post<{ Params: { organizationId: string; pipelineId: string } }>(
        '/api/v1/organizations/:organizationId/crm/pipelines/:pipelineId/stages',
        { preHandler: createTenantContextMiddleware(database) },
        async (request, reply) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'crm.manage')
            const input = crmStageInputSchema.parse(request.body)
            const pipeline = await database.crmPipeline.findFirst({
                where: { id: request.params.pipelineId, organizationId: context.organizationId },
                select: { id: true },
            })
            if (!pipeline) throw new TenantContextError(404, 'CRM pipeline not found')
            const stage = await database.crmPipelineStage.create({
                data: {
                    pipelineId: pipeline.id,
                    name: input.name,
                    slug: input.slug ?? toSlug(input.name),
                    position: input.position,
                },
            })
            await writeAudit(database, context, 'crm.pipeline_stage.created', 'CrmPipelineStage', stage.id)
            return reply.code(201).send(stage)
        }
    )

    app.get<{ Params: { organizationId: string }; Querystring: { status?: string; limit?: string } }>(
        '/api/v1/organizations/:organizationId/crm/leads',
        { preHandler: createTenantContextMiddleware(database) },
        async (request) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'crm.read')
            const query = crmLeadQuerySchema.parse(request.query)
            return database.crmLead.findMany({
                where: { organizationId: context.organizationId, status: query.status },
                include: {
                    contact: true,
                    assignedUser: { select: { id: true, name: true, email: true } },
                    tags: { include: { tag: true } },
                    deals: { include: { stage: true } },
                    summaries: { orderBy: { updatedAt: 'desc' }, take: 1 },
                },
                orderBy: { updatedAt: 'desc' },
                take: query.limit,
            })
        }
    )

    app.post<{ Params: { organizationId: string } }>(
        '/api/v1/organizations/:organizationId/crm/leads',
        { preHandler: createTenantContextMiddleware(database) },
        async (request, reply) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'crm.manage')
            const input = crmLeadInputSchema.parse(request.body)
            await ensureOrganizationContact(database, context.organizationId, input.contactId)
            if (input.assignedUserId)
                await ensureOrganizationUser(database, context.organizationId, input.assignedUserId)
            const now = new Date()
            const lead = await database.crmLead.upsert({
                where: {
                    organizationId_contactId: { organizationId: context.organizationId, contactId: input.contactId },
                },
                update: { source: input.source, assignedUserId: input.assignedUserId, lastContactAt: now },
                create: {
                    organizationId: context.organizationId,
                    contactId: input.contactId,
                    source: input.source,
                    assignedUserId: input.assignedUserId,
                    firstContactAt: now,
                    lastContactAt: now,
                },
                include: { contact: true },
            })
            await writeAudit(database, context, 'crm.lead.created_or_updated', 'CrmLead', lead.id)
            return reply.code(201).send(lead)
        }
    )

    app.get<{ Params: { organizationId: string; leadId: string } }>(
        '/api/v1/organizations/:organizationId/crm/leads/:leadId',
        { preHandler: createTenantContextMiddleware(database) },
        async (request) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'crm.read')
            const lead = await database.crmLead.findFirst({
                where: { id: request.params.leadId, organizationId: context.organizationId },
                include: {
                    contact: {
                        include: {
                            conversations: {
                                include: { messages: { orderBy: { createdAt: 'asc' } } },
                                orderBy: { updatedAt: 'desc' },
                            },
                        },
                    },
                    assignedUser: { select: { id: true, name: true, email: true } },
                    deals: { include: { pipeline: true, stage: true } },
                    tasks: { orderBy: { dueAt: 'asc' } },
                    notes: {
                        include: { author: { select: { id: true, name: true, email: true } } },
                        orderBy: { createdAt: 'desc' },
                    },
                    tags: { include: { tag: true } },
                    summaries: { orderBy: { updatedAt: 'desc' } },
                },
            })
            if (!lead) throw new TenantContextError(404, 'CRM lead not found')
            return lead
        }
    )

    app.patch<{ Params: { organizationId: string; leadId: string } }>(
        '/api/v1/organizations/:organizationId/crm/leads/:leadId',
        { preHandler: createTenantContextMiddleware(database) },
        async (request) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'crm.manage')
            const input = crmLeadUpdateSchema.parse(request.body)
            const existing = await database.crmLead.findFirst({
                where: { id: request.params.leadId, organizationId: context.organizationId },
                select: { id: true },
            })
            if (!existing) throw new TenantContextError(404, 'CRM lead not found')
            if (input.assignedUserId)
                await ensureOrganizationUser(database, context.organizationId, input.assignedUserId)
            const lead = await database.crmLead.update({
                where: { id: existing.id },
                data: { ...input, convertedAt: input.status === 'CONVERTED' ? new Date() : undefined },
            })
            await writeAudit(database, context, 'crm.lead.updated', 'CrmLead', lead.id)
            return lead
        }
    )

    app.post<{ Params: { organizationId: string; leadId: string } }>(
        '/api/v1/organizations/:organizationId/crm/leads/:leadId/deals',
        { preHandler: createTenantContextMiddleware(database) },
        async (request, reply) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'crm.manage')
            const input = crmDealInputSchema.parse(request.body)
            const lead = await database.crmLead.findFirst({
                where: { id: request.params.leadId, organizationId: context.organizationId },
                select: { id: true },
            })
            const stage = await database.crmPipelineStage.findFirst({
                where: {
                    id: input.stageId,
                    pipelineId: input.pipelineId,
                    pipeline: { organizationId: context.organizationId },
                },
                select: { id: true },
            })
            if (!lead || !stage) throw new TenantContextError(404, 'CRM lead or pipeline stage not found')
            if (input.ownerUserId) await ensureOrganizationUser(database, context.organizationId, input.ownerUserId)
            const deal = await database.crmDeal.create({
                data: {
                    organizationId: context.organizationId,
                    leadId: lead.id,
                    pipelineId: input.pipelineId,
                    stageId: stage.id,
                    ownerUserId: input.ownerUserId ?? null,
                    title: input.title,
                    valueKobo: input.valueKobo,
                    expectedCloseAt: input.expectedCloseAt ?? null,
                },
                include: { pipeline: true, stage: true },
            })
            await writeAudit(database, context, 'crm.deal.created', 'CrmDeal', deal.id)
            return reply.code(201).send(deal)
        }
    )

    app.patch<{ Params: { organizationId: string; dealId: string } }>(
        '/api/v1/organizations/:organizationId/crm/deals/:dealId',
        { preHandler: createTenantContextMiddleware(database) },
        async (request) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'crm.manage')
            const input = crmDealUpdateSchema.parse(request.body)
            const existing = await database.crmDeal.findFirst({
                where: { id: request.params.dealId, organizationId: context.organizationId },
                select: { id: true, pipelineId: true },
            })
            if (!existing) throw new TenantContextError(404, 'CRM deal not found')
            if (input.stageId) {
                const stage = await database.crmPipelineStage.findFirst({
                    where: { id: input.stageId, pipelineId: existing.pipelineId },
                    select: { id: true },
                })
                if (!stage) throw new TenantContextError(400, 'Deal stage does not belong to this pipeline')
            }
            if (input.ownerUserId) await ensureOrganizationUser(database, context.organizationId, input.ownerUserId)
            const deal = await database.crmDeal.update({
                where: { id: existing.id },
                data: { ...input, closedAt: input.status && input.status !== 'OPEN' ? new Date() : undefined },
                include: { pipeline: true, stage: true },
            })
            await writeAudit(database, context, 'crm.deal.updated', 'CrmDeal', deal.id)
            return deal
        }
    )

    app.post<{ Params: { organizationId: string } }>(
        '/api/v1/organizations/:organizationId/crm/tasks',
        { preHandler: createTenantContextMiddleware(database) },
        async (request, reply) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'crm.manage')
            const input = crmTaskInputSchema.parse(request.body)
            await ensureCrmLinks(database, context.organizationId, input)
            if (input.assignedUserId)
                await ensureOrganizationUser(database, context.organizationId, input.assignedUserId)
            const task = await database.crmTask.create({
                data: {
                    organizationId: context.organizationId,
                    ...input,
                    leadId: input.leadId ?? null,
                    dealId: input.dealId ?? null,
                    contactId: input.contactId ?? null,
                    assignedUserId: input.assignedUserId ?? null,
                    description: input.description ?? null,
                    dueAt: input.dueAt ?? null,
                },
            })
            await writeAudit(database, context, 'crm.task.created', 'CrmTask', task.id)
            return reply.code(201).send(task)
        }
    )

    app.patch<{ Params: { organizationId: string; taskId: string } }>(
        '/api/v1/organizations/:organizationId/crm/tasks/:taskId',
        { preHandler: createTenantContextMiddleware(database) },
        async (request) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'crm.manage')
            const input = crmTaskUpdateSchema.parse(request.body)
            const existing = await database.crmTask.findFirst({
                where: { id: request.params.taskId, organizationId: context.organizationId },
                select: { id: true },
            })
            if (!existing) throw new TenantContextError(404, 'CRM task not found')
            if (input.assignedUserId)
                await ensureOrganizationUser(database, context.organizationId, input.assignedUserId)
            return database.crmTask.update({ where: { id: existing.id }, data: input })
        }
    )

    app.post<{ Params: { organizationId: string } }>(
        '/api/v1/organizations/:organizationId/crm/notes',
        { preHandler: createTenantContextMiddleware(database) },
        async (request, reply) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'crm.manage')
            const input = crmNoteInputSchema.parse(request.body)
            await ensureCrmLinks(database, context.organizationId, input)
            const note = await database.crmNote.create({
                data: {
                    organizationId: context.organizationId,
                    ...input,
                    leadId: input.leadId ?? null,
                    dealId: input.dealId ?? null,
                    contactId: input.contactId ?? null,
                    authorUserId: context.userId,
                },
            })
            await writeAudit(database, context, 'crm.note.created', 'CrmNote', note.id)
            return reply.code(201).send(note)
        }
    )

    app.get<{ Params: { organizationId: string } }>(
        '/api/v1/organizations/:organizationId/crm/tags',
        { preHandler: createTenantContextMiddleware(database) },
        async (request) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'crm.read')
            return database.crmTag.findMany({
                where: { organizationId: context.organizationId },
                orderBy: { name: 'asc' },
            })
        }
    )

    app.post<{ Params: { organizationId: string } }>(
        '/api/v1/organizations/:organizationId/crm/tags',
        { preHandler: createTenantContextMiddleware(database) },
        async (request, reply) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'crm.manage')
            const input = crmTagInputSchema.parse(request.body)
            const tag = await database.crmTag.create({
                data: { organizationId: context.organizationId, name: input.name, color: input.color ?? null },
            })
            await writeAudit(database, context, 'crm.tag.created', 'CrmTag', tag.id)
            return reply.code(201).send(tag)
        }
    )

    app.post<{ Params: { organizationId: string; leadId: string; tagId: string } }>(
        '/api/v1/organizations/:organizationId/crm/leads/:leadId/tags/:tagId',
        { preHandler: createTenantContextMiddleware(database) },
        async (request, reply) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'crm.manage')
            const [lead, tag] = await Promise.all([
                database.crmLead.findFirst({
                    where: { id: request.params.leadId, organizationId: context.organizationId },
                    select: { id: true },
                }),
                database.crmTag.findFirst({
                    where: { id: request.params.tagId, organizationId: context.organizationId },
                    select: { id: true },
                }),
            ])
            if (!lead || !tag) throw new TenantContextError(404, 'CRM lead or tag not found')
            return reply.code(201).send(
                await database.crmLeadTag.upsert({
                    where: { leadId_tagId: { leadId: lead.id, tagId: tag.id } },
                    update: {},
                    create: { leadId: lead.id, tagId: tag.id },
                })
            )
        }
    )

    app.get<{ Params: { organizationId: string; contactId: string } }>(
        '/api/v1/organizations/:organizationId/crm/contacts/:contactId/history',
        { preHandler: createTenantContextMiddleware(database) },
        async (request) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'crm.read')
            const contact = await database.contact.findFirst({
                where: { id: request.params.contactId, organizationId: context.organizationId },
                include: {
                    conversations: {
                        include: { messages: { orderBy: { createdAt: 'asc' } }, crmSummaries: true },
                        orderBy: { updatedAt: 'desc' },
                    },
                    crmLeads: {
                        include: {
                            deals: { include: { pipeline: true, stage: true } },
                            tasks: true,
                            notes: true,
                            tags: { include: { tag: true } },
                        },
                    },
                },
            })
            if (!contact) throw new TenantContextError(404, 'CRM contact not found')
            return contact
        }
    )

    app.post<{ Params: { organizationId: string; conversationId: string } }>(
        '/api/v1/organizations/:organizationId/crm/conversations/:conversationId/summarize',
        { preHandler: createTenantContextMiddleware(database) },
        async (request) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'crm.manage')
            return summarizeConversation(database, ai, {
                organizationId: context.organizationId,
                conversationId: request.params.conversationId,
            })
        }
    )

    app.get<{ Params: { organizationId: string } }>(
        '/api/v1/organizations/:organizationId/crm/reports',
        { preHandler: createTenantContextMiddleware(database) },
        async (request) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'crm.read')
            const [leads, deals, tasks] = await Promise.all([
                database.crmLead.groupBy({
                    by: ['status'],
                    where: { organizationId: context.organizationId },
                    _count: { _all: true },
                }),
                database.crmDeal.groupBy({
                    by: ['status'],
                    where: { organizationId: context.organizationId },
                    _sum: { valueKobo: true },
                    _count: { _all: true },
                }),
                database.crmTask.groupBy({
                    by: ['status'],
                    where: { organizationId: context.organizationId },
                    _count: { _all: true },
                }),
            ])
            return { leads, deals, tasks }
        }
    )

    app.post<{ Params: { organizationId: string } }>(
        '/api/v1/organizations/:organizationId/channels',
        { preHandler: createTenantContextMiddleware(database) },
        async (request, reply) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'channels.manage')
            const input = channelAccountInputSchema.parse(request.body)
            // Prove the credentials work before storing them, so a send-time failure
            // means a revoked token rather than a typo at setup.
            await verifyChannelCredentials(
                {
                    id: `${input.provider}:${input.externalId}`,
                    provider: input.provider,
                    externalId: input.externalId,
                    credentials: input.credentials,
                },
                env
            )
            // Tenant credentials are encrypted at rest. Refuse to store them at all rather
            // than silently persisting plaintext when no key is configured.
            if (input.credentials && !env.CREDENTIALS_ENCRYPTION_KEY)
                throw new TenantContextError(
                    503,
                    'Channel credential storage is not configured; set CREDENTIALS_ENCRYPTION_KEY'
                )
            const credentials = (input.credentials
                ? encryptSecret(input.credentials, env.CREDENTIALS_ENCRYPTION_KEY)
                : {}) as unknown as Prisma.InputJsonValue
            const channel = await database.channelAccount.upsert({
                where: {
                    organizationId_provider_externalId: {
                        organizationId: context.organizationId,
                        provider: input.provider,
                        externalId: input.externalId,
                    },
                },
                update: {
                    displayName: input.displayName,
                    isActive: true,
                    ...(input.credentials ? { credentials } : {}),
                },
                create: {
                    organizationId: context.organizationId,
                    provider: input.provider,
                    externalId: input.externalId,
                    displayName: input.displayName,
                    credentials,
                },
            })
            await writeAudit(database, context, 'channel_account.upserted', 'ChannelAccount', channel.id)
            return reply.code(201).send(redactChannelAccount(channel))
        }
    )

    app.get<{ Params: { organizationId: string } }>(
        '/api/v1/organizations/:organizationId/staff-directory',
        { preHandler: createTenantContextMiddleware(database) },
        async (request) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'helpdesk.read')
            return database.staffDirectoryEntry.findMany({
                where: { organizationId: context.organizationId },
                select: { id: true, identifier: true, email: true, userId: true, createdAt: true, updatedAt: true },
                orderBy: { identifier: 'asc' },
            })
        }
    )

    app.post<{ Params: { organizationId: string } }>(
        '/api/v1/organizations/:organizationId/staff-directory',
        { preHandler: createTenantContextMiddleware(database) },
        async (request, reply) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'helpdesk.configure')
            const input = staffDirectoryInputSchema.parse(request.body)
            if (
                input.userId &&
                !(await database.organizationMembership.findFirst({
                    where: { organizationId: context.organizationId, userId: input.userId, status: 'ACTIVE' },
                    select: { id: true },
                }))
            )
                throw new TenantContextError(404, 'The selected staff member is not active in this organization')
            const entry = await database.staffDirectoryEntry.upsert({
                where: {
                    organizationId_identifier: { organizationId: context.organizationId, identifier: input.identifier },
                },
                update: { email: input.email.toLowerCase(), userId: input.userId ?? null },
                create: {
                    organizationId: context.organizationId,
                    identifier: input.identifier,
                    email: input.email.toLowerCase(),
                    userId: input.userId ?? null,
                },
            })
            await writeAudit(database, context, 'staff_directory.updated', 'StaffDirectoryEntry', entry.id)
            return reply.code(201).send(entry)
        }
    )

    app.get<{ Params: { organizationId: string } }>(
        '/api/v1/organizations/:organizationId/ai-safety',
        { preHandler: createTenantContextMiddleware(database) },
        async (request) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'organizations.read')
            return database.organization.findFirst({
                where: { id: context.organizationId },
                select: { aiMonthlyCapNgn: true, aiRedactionRelaxed: true },
            })
        }
    )

    app.patch<{ Params: { organizationId: string } }>(
        '/api/v1/organizations/:organizationId/ai-safety',
        { preHandler: createTenantContextMiddleware(database) },
        async (request) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'organizations.manage')
            const input = aiSafetyInputSchema.parse(request.body)
            const organization = await database.organization.update({
                where: { id: context.organizationId },
                data: { aiMonthlyCapNgn: input.monthlyCapNgn, aiRedactionRelaxed: input.redactionRelaxed },
                select: { aiMonthlyCapNgn: true, aiRedactionRelaxed: true },
            })
            await writeAudit(database, context, 'ai.safety.updated', 'Organization', context.organizationId)
            return organization
        }
    )

    app.post<{ Params: { organizationId: string; contactId: string } }>(
        '/api/v1/organizations/:organizationId/contacts/:contactId/verification/request',
        { preHandler: createTenantContextMiddleware(database) },
        async (request) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'helpdesk.manage')
            const input = contactVerificationRequestSchema.parse(request.body)
            const [contact, staff] = await Promise.all([
                database.contact.findFirst({
                    where: { id: request.params.contactId, organizationId: context.organizationId },
                    select: { id: true },
                }),
                database.staffDirectoryEntry.findFirst({
                    where: { organizationId: context.organizationId, identifier: input.staffIdentifier },
                    select: { userId: true, email: true },
                }),
            ])
            if (!contact || !staff?.userId)
                throw new TenantContextError(404, 'The contact or staff directory entry was not found')
            const challengeId = randomUUID()
            const code = String(randomInt(100000, 1_000_000))
            const expiresAt = new Date(Date.now() + 10 * 60_000)
            await database.contactVerificationChallenge.create({
                data: {
                    id: challengeId,
                    organizationId: context.organizationId,
                    contactId: contact.id,
                    userId: staff.userId,
                    otpHash: hashOpaqueToken(`${challengeId}:${code}`),
                    expiresAt,
                },
            })
            if (process.env.NODE_ENV !== 'test') {
                try {
                    await sendContactVerificationOtp({ to: staff.email, code })
                } catch (error) {
                    await database.contactVerificationChallenge
                        .delete({ where: { id: challengeId } })
                        .catch(() => undefined)
                    requestLogError(
                        app,
                        error instanceof Error ? error : new Error('Contact verification email failed')
                    )
                    throw new TenantContextError(503, 'Verification delivery is temporarily unavailable')
                }
            }
            await writeAudit(database, context, 'contact.verification.requested', 'Contact', contact.id)
            return { challengeId, expiresAt, ...(process.env.NODE_ENV === 'test' ? { otp: code } : {}) }
        }
    )

    app.post<{ Params: { organizationId: string; contactId: string } }>(
        '/api/v1/organizations/:organizationId/contacts/:contactId/verification/confirm',
        { preHandler: createTenantContextMiddleware(database) },
        async (request) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'helpdesk.manage')
            const input = contactVerificationConfirmSchema.parse(request.body)
            const challenge = await database.contactVerificationChallenge.findFirst({
                where: {
                    id: input.challengeId,
                    organizationId: context.organizationId,
                    contactId: request.params.contactId,
                    consumedAt: null,
                },
                include: { contact: { select: { verifiedUserId: true } } },
            })
            if (!challenge || challenge.expiresAt <= new Date() || challenge.attempts >= 5)
                throw new TenantContextError(400, 'The verification challenge is invalid or expired')
            if (hashOpaqueToken(`${challenge.id}:${input.otp}`) !== challenge.otpHash) {
                await database.contactVerificationChallenge.update({
                    where: { id: challenge.id },
                    data: { attempts: { increment: 1 } },
                })
                await writeAudit(database, context, 'contact.verification.failed', 'Contact', request.params.contactId)
                throw new TenantContextError(400, 'The verification code is invalid')
            }
            if (
                challenge.contact.verifiedUserId &&
                challenge.contact.verifiedUserId !== challenge.userId &&
                !['OWNER', 'ADMIN'].includes(context.roleName)
            )
                throw new AuthorizationError('Only an organization administrator can rebind a verified contact')
            if (
                !(await database.organizationMembership.findFirst({
                    where: { organizationId: context.organizationId, userId: challenge.userId, status: 'ACTIVE' },
                    select: { id: true },
                }))
            )
                throw new TenantContextError(400, 'The staff member is no longer active in this organization')
            const verifiedAt = new Date()
            await database.$transaction([
                database.contact.update({
                    where: { id: request.params.contactId },
                    data: { verifiedUserId: challenge.userId, verifiedAt, verificationMethod: 'EMAIL_OTP' },
                }),
                database.contactVerificationChallenge.update({
                    where: { id: challenge.id },
                    data: { consumedAt: verifiedAt },
                }),
                database.auditLog.create({
                    data: {
                        organizationId: context.organizationId,
                        actorUserId: context.userId,
                        action: challenge.contact.verifiedUserId
                            ? 'contact.verification.rebound'
                            : 'contact.verification.bound',
                        entityType: 'Contact',
                        entityId: request.params.contactId,
                    },
                }),
            ])
            return {
                contactId: request.params.contactId,
                verifiedUserId: challenge.userId,
                verifiedAt,
                verificationMethod: 'EMAIL_OTP',
            }
        }
    )

    app.get<{ Params: { organizationId: string } }>(
        '/api/v1/organizations/:organizationId/helpdesk/departments',
        { preHandler: createTenantContextMiddleware(database) },
        async (request) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'helpdesk.read')
            return database.helpdeskDepartment.findMany({
                where: { organizationId: context.organizationId, isActive: true },
                include: { categories: { where: { isActive: true }, orderBy: { name: 'asc' } } },
                orderBy: { name: 'asc' },
            })
        }
    )

    app.post<{ Params: { organizationId: string } }>(
        '/api/v1/organizations/:organizationId/helpdesk/departments',
        { preHandler: createTenantContextMiddleware(database) },
        async (request, reply) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'helpdesk.configure')
            const input = helpdeskDepartmentInputSchema.parse(request.body)
            const department = await database.helpdeskDepartment.create({
                data: {
                    organizationId: context.organizationId,
                    code: input.code,
                    name: input.name,
                    slug: input.slug ?? toSlug(input.name),
                },
            })
            await writeAudit(database, context, 'helpdesk.department.created', 'HelpdeskDepartment', department.id)
            return reply.code(201).send(department)
        }
    )

    app.post<{ Params: { organizationId: string } }>(
        '/api/v1/organizations/:organizationId/helpdesk/categories',
        { preHandler: createTenantContextMiddleware(database) },
        async (request, reply) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'helpdesk.configure')
            const input = helpdeskCategoryInputSchema.parse(request.body)
            const department = await database.helpdeskDepartment.findFirst({
                where: { id: input.departmentId, organizationId: context.organizationId, isActive: true },
                select: { id: true },
            })
            if (!department)
                throw new TenantContextError(404, 'The selected department does not belong to this organization')
            const category = await database.helpdeskCategory.create({
                data: {
                    organizationId: context.organizationId,
                    departmentId: department.id,
                    name: input.name,
                    slug: input.slug ?? toSlug(input.name),
                },
            })
            await writeAudit(database, context, 'helpdesk.category.created', 'HelpdeskCategory', category.id)
            return reply.code(201).send(category)
        }
    )

    app.get<{ Params: { organizationId: string } }>(
        '/api/v1/organizations/:organizationId/helpdesk/sla-policies',
        { preHandler: createTenantContextMiddleware(database) },
        async (request) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'helpdesk.read')
            return database.helpdeskSlaPolicy.findMany({
                where: { organizationId: context.organizationId },
                orderBy: { priority: 'asc' },
            })
        }
    )

    app.put<{ Params: { organizationId: string; priority: string } }>(
        '/api/v1/organizations/:organizationId/helpdesk/sla-policies/:priority',
        { preHandler: createTenantContextMiddleware(database) },
        async (request) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'helpdesk.configure')
            const priority = helpdeskPrioritySchema.parse(request.params.priority)
            const input = helpdeskSlaPolicyInputSchema.parse(request.body)
            const policy = await database.helpdeskSlaPolicy.upsert({
                where: { organizationId_priority: { organizationId: context.organizationId, priority } },
                update: input,
                create: { organizationId: context.organizationId, priority, ...input },
            })
            await writeAudit(database, context, 'helpdesk.sla_policy.updated', 'HelpdeskSlaPolicy', policy.id)
            return policy
        }
    )

    app.get<{
        Params: { organizationId: string }
        Querystring: { query?: string; departmentId?: string; categoryId?: string; limit?: string }
    }>(
        '/api/v1/organizations/:organizationId/helpdesk/knowledge/articles',
        { preHandler: createTenantContextMiddleware(database) },
        async (request) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'helpdesk.read')
            const query = helpdeskKnowledgeQuerySchema.parse(request.query)
            const terms = query.query ? knowledgeTerms(query.query) : []
            const articles = await database.helpdeskKnowledgeArticle.findMany({
                where: {
                    organizationId: context.organizationId,
                    isPublished: true,
                    ...(query.departmentId ? { departmentId: query.departmentId } : {}),
                    ...(query.categoryId ? { categoryId: query.categoryId } : {}),
                    ...(terms.length
                        ? {
                              OR: terms.flatMap((term) => [
                                  { title: { contains: term, mode: 'insensitive' as const } },
                                  { content: { contains: term, mode: 'insensitive' as const } },
                              ]),
                          }
                        : {}),
                },
                include: {
                    department: { select: { id: true, code: true, name: true } },
                    category: { select: { id: true, name: true } },
                    chunks: { select: { id: true, chunkIndex: true, content: true, embedding: true } },
                },
                orderBy: { updatedAt: 'desc' },
                take: terms.length ? Math.min(query.limit * 5, 500) : query.limit,
            })
            // A confidence floor applies only to an actual search; browsing without a query
            // must still list articles rather than silently return nothing.
            const relevanceFloor = query.query ? KNOWLEDGE_RELEVANCE_FLOOR : 0
            return articles
                .map((article) => ({
                    article,
                    bestChunk: retrieveKnowledgeChunks(
                        {
                            articleId: article.id,
                            articleTitle: article.title,
                            articleSlug: article.slug,
                            chunks: article.chunks.length
                                ? article.chunks
                                : [
                                      {
                                          chunkIndex: 0,
                                          content: article.content,
                                          embedding:
                                              buildKnowledgeChunks(article.title, article.content)[0]?.embedding ?? [],
                                      },
                                  ],
                        },
                        query.query ?? article.title,
                        relevanceFloor
                    )[0],
                }))
                .filter((entry): entry is { article: (typeof articles)[number]; bestChunk: KnowledgeRetrievedChunk } =>
                    Boolean(entry.bestChunk)
                )
                .sort(
                    (left, right) =>
                        right.bestChunk.score - left.bestChunk.score ||
                        right.article.updatedAt.getTime() - left.article.updatedAt.getTime()
                )
                .slice(0, query.limit)
                .map(({ article, bestChunk }) => ({
                    ...article,
                    chunks: undefined,
                    relevance: bestChunk.score,
                    matchedTerms: bestChunk.matchedTerms,
                    citation: {
                        source: 'helpdesk.knowledge_chunk',
                        articleId: article.id,
                        chunkId: bestChunk.chunkId ?? null,
                        chunkIndex: bestChunk.chunkIndex,
                        title: article.title,
                        slug: article.slug,
                    },
                    context: bestChunk.content,
                }))
        }
    )

    app.post<{ Params: { organizationId: string } }>(
        '/api/v1/organizations/:organizationId/helpdesk/knowledge/articles',
        { preHandler: createTenantContextMiddleware(database) },
        async (request, reply) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'helpdesk.configure')
            const input = helpdeskKnowledgeArticleInputSchema.parse(request.body)
            const links = await resolveKnowledgeLinks(
                database,
                context.organizationId,
                input.departmentId ?? null,
                input.categoryId ?? null
            )
            const chunks = buildKnowledgeChunks(input.title, input.content)
            const article = await database.$transaction(async (transaction) => {
                const created = await transaction.helpdeskKnowledgeArticle.create({
                    data: {
                        organizationId: context.organizationId,
                        ...links,
                        title: input.title,
                        slug: input.slug ?? toSlug(input.title),
                        content: input.content,
                        isPublished: input.isPublished,
                    },
                    include: { department: true, category: true },
                })
                await transaction.helpdeskKnowledgeChunk.createMany({
                    data: chunks.map((chunk) => ({
                        organizationId: context.organizationId,
                        articleId: created.id,
                        ...chunk,
                    })),
                })
                return created
            })
            await writeAudit(
                database,
                context,
                'helpdesk.knowledge_article.created',
                'HelpdeskKnowledgeArticle',
                article.id
            )
            return reply.code(201).send(article)
        }
    )

    app.patch<{ Params: { organizationId: string; articleId: string } }>(
        '/api/v1/organizations/:organizationId/helpdesk/knowledge/articles/:articleId',
        { preHandler: createTenantContextMiddleware(database) },
        async (request) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'helpdesk.configure')
            const input = helpdeskKnowledgeArticleInputSchema.partial().parse(request.body)
            const existing = await database.helpdeskKnowledgeArticle.findFirst({
                where: { id: request.params.articleId, organizationId: context.organizationId },
                select: { id: true },
            })
            if (!existing) throw new TenantContextError(404, 'Knowledge article not found')
            const links =
                input.departmentId !== undefined || input.categoryId !== undefined
                    ? await resolveKnowledgeLinks(
                          database,
                          context.organizationId,
                          input.departmentId ?? null,
                          input.categoryId ?? null
                      )
                    : {}
            const article = await database.$transaction(async (transaction) => {
                const updated = await transaction.helpdeskKnowledgeArticle.update({
                    where: { id: existing.id },
                    data: { ...input, ...links, slug: input.slug ?? (input.title ? toSlug(input.title) : undefined) },
                    include: { department: true, category: true },
                })
                const chunks = buildKnowledgeChunks(updated.title, updated.content)
                await transaction.helpdeskKnowledgeChunk.deleteMany({ where: { articleId: updated.id } })
                await transaction.helpdeskKnowledgeChunk.createMany({
                    data: chunks.map((chunk) => ({
                        organizationId: context.organizationId,
                        articleId: updated.id,
                        ...chunk,
                    })),
                })
                return updated
            })
            await writeAudit(
                database,
                context,
                'helpdesk.knowledge_article.updated',
                'HelpdeskKnowledgeArticle',
                article.id
            )
            return article
        }
    )

    app.get<{ Params: { organizationId: string } }>(
        '/api/v1/organizations/:organizationId/overview',
        { preHandler: createTenantContextMiddleware(database) },
        async (request) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'conversations.read')
            const query = overviewQuerySchema.parse(request.query)
            const since = new Date(Date.now() - query.hours * 60 * 60_000)
            const scope = { organizationId: context.organizationId }
            const sinceScope = { ...scope, createdAt: { gte: since } }

            const [inbound, outbound, failed, openHandoffs, activeChannels, channels, waiting] = await Promise.all([
                database.message.count({ where: { ...sinceScope, direction: 'INBOUND' } }),
                database.message.count({ where: { ...sinceScope, direction: 'OUTBOUND' } }),
                database.message.count({ where: { ...sinceScope, status: 'FAILED' } }),
                database.conversation.count({ where: { ...scope, status: 'HANDED_OFF' } }),
                database.channelAccount.count({ where: { ...scope, isActive: true } }),
                database.channelAccount.findMany({
                    where: scope,
                    select: { id: true, provider: true, displayName: true, externalId: true, isActive: true },
                    orderBy: { createdAt: 'asc' },
                }),
                database.conversation.findMany({
                    where: { ...scope, status: 'HANDED_OFF' },
                    take: 5,
                    orderBy: { lastMessageAt: 'desc' },
                    select: {
                        id: true,
                        lastMessageAt: true,
                        contact: { select: { name: true, externalId: true } },
                        assignedUser: { select: { name: true, email: true } },
                    },
                }),
            ])

            // Per-channel counts run as one grouped query rather than one per channel.
            const perChannel = await database.message.groupBy({
                by: ['conversationId'],
                where: sinceScope,
                _count: { _all: true },
            })
            const conversationChannels = perChannel.length
                ? await database.conversation.findMany({
                      where: { id: { in: perChannel.map((row) => row.conversationId) } },
                      select: { id: true, channelAccountId: true },
                  })
                : []
            const channelTotals = new Map<string, number>()
            for (const row of perChannel) {
                const channelId = conversationChannels.find((item) => item.id === row.conversationId)?.channelAccountId
                if (channelId) channelTotals.set(channelId, (channelTotals.get(channelId) ?? 0) + row._count._all)
            }

            return {
                windowHours: query.hours,
                since,
                messages: { inbound, outbound, total: inbound + outbound, failed },
                // Share of replies sent without a human taking the conversation over.
                automationRate: outbound > 0 ? Number(((outbound - openHandoffs) / outbound).toFixed(4)) : null,
                openHandoffs,
                activeChannels,
                totalChannels: channels.length,
                channels: channels.map((channel) => ({
                    id: channel.id,
                    provider: channel.provider,
                    label: channel.displayName ?? channel.externalId,
                    isActive: channel.isActive,
                    messages: channelTotals.get(channel.id) ?? 0,
                })),
                needsHuman: waiting.map((conversation) => ({
                    id: conversation.id,
                    contact: conversation.contact.name ?? conversation.contact.externalId,
                    assignedTo: conversation.assignedUser?.name ?? conversation.assignedUser?.email ?? null,
                    lastMessageAt: conversation.lastMessageAt,
                })),
            }
        }
    )

    app.get<{ Params: { organizationId: string } }>(
        '/api/v1/organizations/:organizationId/helpdesk/metrics',
        { preHandler: createTenantContextMiddleware(database) },
        async (request) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'helpdesk.read')
            const now = new Date()
            const [total, overdue, statuses, priorities] = await Promise.all([
                database.helpdeskTicket.count({
                    where: { organizationId: context.organizationId, ...confidentialTicketScope(context) },
                }),
                database.helpdeskTicket.count({
                    where: {
                        organizationId: context.organizationId,
                        status: { notIn: ['RESOLVED', 'CLOSED', 'CANCELLED'] },
                        resolutionDueAt: { lt: now },
                        ...confidentialTicketScope(context),
                    },
                }),
                database.helpdeskTicket.groupBy({
                    by: ['status'],
                    where: { organizationId: context.organizationId, ...confidentialTicketScope(context) },
                    _count: { _all: true },
                }),
                database.helpdeskTicket.groupBy({
                    by: ['priority'],
                    where: { organizationId: context.organizationId, ...confidentialTicketScope(context) },
                    _count: { _all: true },
                }),
            ])
            return {
                total,
                overdue,
                byStatus: Object.fromEntries(statuses.map((item) => [item.status, item._count._all])),
                byPriority: Object.fromEntries(priorities.map((item) => [item.priority, item._count._all])),
            }
        }
    )

    app.get<{ Params: { organizationId: string }; Querystring: { from?: string; to?: string; limit?: string } }>(
        '/api/v1/organizations/:organizationId/helpdesk/reports/tickets.csv',
        { preHandler: createTenantContextMiddleware(database) },
        async (request, reply) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'helpdesk.read')
            const query = helpdeskReportQuerySchema.parse(request.query)
            const tickets = await database.helpdeskTicket.findMany({
                where: {
                    organizationId: context.organizationId,
                    ...confidentialTicketScope(context),
                    ...(query.from || query.to
                        ? {
                              createdAt: {
                                  ...(query.from ? { gte: query.from } : {}),
                                  ...(query.to ? { lte: query.to } : {}),
                              },
                          }
                        : {}),
                },
                include: {
                    department: { select: { name: true } },
                    category: { select: { name: true } },
                    assignedAgent: { select: { name: true, email: true } },
                },
                orderBy: { createdAt: 'desc' },
                take: query.limit,
            })
            const headers = [
                'ticketNumber',
                'title',
                'department',
                'category',
                'status',
                'priority',
                'assignedAgent',
                'source',
                'createdAt',
                'firstResponseDueAt',
                'resolutionDueAt',
                'resolvedAt',
                'closedAt',
            ]
            const rows = tickets.map((ticket) => [
                ticket.ticketNumber,
                ticket.title,
                ticket.department.name,
                ticket.category.name,
                ticket.status,
                ticket.priority,
                ticket.assignedAgent?.name || ticket.assignedAgent?.email || '',
                ticket.source,
                ticket.createdAt.toISOString(),
                ticket.firstResponseDueAt?.toISOString() || '',
                ticket.resolutionDueAt?.toISOString() || '',
                ticket.resolvedAt?.toISOString() || '',
                ticket.closedAt?.toISOString() || '',
            ])
            const csv = [headers, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n'
            await writeAudit(
                database,
                context,
                'helpdesk.report.exported',
                'HelpdeskTicketReport',
                context.organizationId
            )
            return reply
                .header('Content-Type', 'text/csv; charset=utf-8')
                .header('Content-Disposition', 'attachment; filename="helpdesk-tickets.csv"')
                .send(csv)
        }
    )

    app.get<{
        Params: { organizationId: string }
        Querystring: { status?: string; priority?: string; limit?: string }
    }>(
        '/api/v1/organizations/:organizationId/helpdesk/tickets',
        { preHandler: createTenantContextMiddleware(database) },
        async (request) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'helpdesk.read')
            const query = helpdeskTicketQuerySchema.parse(request.query)
            return database.helpdeskTicket.findMany({
                where: {
                    organizationId: context.organizationId,
                    ...confidentialTicketScope(context),
                    ...(query.status ? { status: query.status } : {}),
                    ...(query.priority ? { priority: query.priority } : {}),
                },
                include: {
                    department: true,
                    category: true,
                    slaPolicy: true,
                    assignedAgent: { select: { id: true, name: true, email: true } },
                    requesterContact: { select: { id: true, name: true, externalId: true, phone: true } },
                },
                orderBy: { createdAt: 'desc' },
                take: query.limit,
            })
        }
    )

    app.post<{ Params: { organizationId: string } }>(
        '/api/v1/organizations/:organizationId/helpdesk/tickets',
        { preHandler: createTenantContextMiddleware(database) },
        async (request, reply) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'helpdesk.manage')
            const input = helpdeskTicketInputSchema.parse(request.body)
            const [department, category] = await Promise.all([
                database.helpdeskDepartment.findFirst({
                    where: { id: input.departmentId, organizationId: context.organizationId, isActive: true },
                    select: { id: true, code: true },
                }),
                database.helpdeskCategory.findFirst({
                    where: {
                        id: input.categoryId,
                        organizationId: context.organizationId,
                        departmentId: input.departmentId,
                        isActive: true,
                    },
                    select: { id: true },
                }),
            ])
            if (!department || !category)
                throw new TenantContextError(404, 'The selected Helpdesk department or category is invalid')
            const slaPolicy = await database.helpdeskSlaPolicy.findFirst({
                where: { organizationId: context.organizationId, priority: input.priority, isActive: true },
            })
            if (
                input.branchId &&
                !(await database.branch.findFirst({
                    where: { id: input.branchId, organizationId: context.organizationId },
                    select: { id: true },
                }))
            )
                throw new TenantContextError(404, 'The selected branch does not belong to this organization')
            const requesterContact = input.requesterContactId
                ? await database.contact.findFirst({
                      where: { id: input.requesterContactId, organizationId: context.organizationId },
                      select: { id: true, verifiedUserId: true },
                  })
                : null
            if (input.requesterContactId && !requesterContact)
                throw new TenantContextError(404, 'The selected requester does not belong to this organization')
            if (
                input.requesterUserId &&
                !(await database.organizationMembership.findFirst({
                    where: { organizationId: context.organizationId, userId: input.requesterUserId, status: 'ACTIVE' },
                    select: { id: true },
                }))
            )
                throw new TenantContextError(404, 'The selected requester is not an active organization member')
            const requesterUserId = input.requesterUserId ?? requesterContact?.verifiedUserId ?? null
            const year = new Date().getUTCFullYear()
            const now = new Date()
            const ticket = await database.$transaction(async (transaction) => {
                const sequence = await transaction.helpdeskTicketSequence.upsert({
                    where: {
                        organizationId_departmentCode_year: {
                            organizationId: context.organizationId,
                            departmentCode: department.code,
                            year,
                        },
                    },
                    update: { nextValue: { increment: 1 } },
                    create: {
                        organizationId: context.organizationId,
                        departmentCode: department.code,
                        year,
                        nextValue: 2,
                    },
                })
                const ticketNumber = `${department.code}-${year}-${String(sequence.nextValue - 1).padStart(6, '0')}`
                const created = await transaction.helpdeskTicket.create({
                    data: {
                        organizationId: context.organizationId,
                        departmentId: department.id,
                        categoryId: category.id,
                        slaPolicyId: slaPolicy?.id ?? null,
                        branchId: input.branchId ?? null,
                        requesterContactId: input.requesterContactId ?? null,
                        requesterUserId,
                        requesterVerified: Boolean(requesterUserId),
                        ticketNumber,
                        title: input.title,
                        description: input.description,
                        source: input.source,
                        priority: input.priority,
                        isConfidential: input.isConfidential,
                        firstResponseDueAt: slaPolicy
                            ? new Date(now.getTime() + slaPolicy.firstResponseMinutes * 60_000)
                            : null,
                        resolutionDueAt: slaPolicy
                            ? new Date(now.getTime() + slaPolicy.resolutionMinutes * 60_000)
                            : null,
                    },
                    include: { department: true, category: true, slaPolicy: true },
                })
                await transaction.helpdeskTicketStatusHistory.create({
                    data: {
                        organizationId: context.organizationId,
                        ticketId: created.id,
                        toStatus: 'NEW',
                        actorUserId: context.userId,
                        reason: 'Ticket created',
                    },
                })
                return created
            })
            await writeAudit(database, context, 'helpdesk.ticket.created', 'HelpdeskTicket', ticket.id)
            return reply.code(201).send(ticket)
        }
    )

    app.get<{ Params: { organizationId: string; ticketId: string } }>(
        '/api/v1/organizations/:organizationId/helpdesk/tickets/:ticketId',
        { preHandler: createTenantContextMiddleware(database) },
        async (request) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'helpdesk.read')
            const ticket = await database.helpdeskTicket.findFirst({
                where: {
                    id: request.params.ticketId,
                    organizationId: context.organizationId,
                    ...confidentialTicketScope(context),
                },
                include: {
                    department: true,
                    category: true,
                    slaPolicy: true,
                    assignedAgent: { select: { id: true, name: true, email: true } },
                    requesterContact: true,
                    comments: {
                        include: { author: { select: { id: true, name: true, email: true } } },
                        orderBy: { createdAt: 'asc' },
                    },
                    statusHistory: { orderBy: { createdAt: 'asc' } },
                },
            })
            if (!ticket) throw new TenantContextError(404, 'Helpdesk ticket not found')
            return ticket
        }
    )

    app.patch<{ Params: { organizationId: string; ticketId: string } }>(
        '/api/v1/organizations/:organizationId/helpdesk/tickets/:ticketId',
        { preHandler: createTenantContextMiddleware(database) },
        async (request) => {
            const context = requireTenant(request)
            const input = helpdeskTicketUpdateSchema.parse(request.body)
            authorize(
                context,
                request.params.organizationId,
                input.assignedAgentId !== undefined ? 'helpdesk.assign' : 'helpdesk.manage'
            )
            const existing = await database.helpdeskTicket.findFirst({
                where: {
                    id: request.params.ticketId,
                    organizationId: context.organizationId,
                    ...confidentialTicketScope(context),
                },
                select: { id: true, status: true, departmentId: true, categoryId: true, sourceMessageId: true },
            })
            if (!existing) throw new TenantContextError(404, 'Helpdesk ticket not found')
            if (
                input.assignedAgentId &&
                !(await database.organizationMembership.findFirst({
                    where: { organizationId: context.organizationId, userId: input.assignedAgentId, status: 'ACTIVE' },
                    select: { id: true },
                }))
            )
                throw new TenantContextError(404, 'The selected agent is not an active organization member')
            const priorityPolicy = input.priority
                ? await database.helpdeskSlaPolicy.findFirst({
                      where: { organizationId: context.organizationId, priority: input.priority, isActive: true },
                  })
                : null
            const now = new Date()
            const departmentId = input.departmentId ?? existing.departmentId
            const categoryId = input.categoryId ?? existing.categoryId
            const category = await database.helpdeskCategory.findFirst({
                where: { id: categoryId, departmentId, organizationId: context.organizationId, isActive: true },
                select: { id: true },
            })
            if (!category) throw new TenantContextError(404, 'The selected Helpdesk category is invalid')
            const ticket = await database.$transaction(async (transaction) => {
                const updated = await transaction.helpdeskTicket.update({
                    where: { id: existing.id },
                    data: {
                        status: input.status,
                        priority: input.priority,
                        slaPolicyId: input.priority ? (priorityPolicy?.id ?? null) : undefined,
                        firstResponseDueAt:
                            input.priority && priorityPolicy
                                ? new Date(now.getTime() + priorityPolicy.firstResponseMinutes * 60_000)
                                : input.priority
                                  ? null
                                  : undefined,
                        resolutionDueAt:
                            input.priority && priorityPolicy
                                ? new Date(now.getTime() + priorityPolicy.resolutionMinutes * 60_000)
                                : input.priority
                                  ? null
                                  : undefined,
                        assignedAgentId: input.assignedAgentId,
                        departmentId: input.departmentId,
                        categoryId: input.categoryId,
                        ...(input.status === 'RESOLVED' ? { resolvedAt: new Date() } : {}),
                        ...(input.status === 'CLOSED' ? { closedAt: new Date() } : {}),
                    },
                    include: {
                        department: true,
                        category: true,
                        slaPolicy: true,
                        assignedAgent: { select: { id: true, name: true, email: true } },
                    },
                })
                if (input.status && input.status !== existing.status)
                    await transaction.helpdeskTicketStatusHistory.create({
                        data: {
                            organizationId: context.organizationId,
                            ticketId: existing.id,
                            fromStatus: existing.status,
                            toStatus: input.status,
                            actorUserId: context.userId,
                            reason: input.reason,
                        },
                    })
                return updated
            })
            await writeAudit(database, context, 'helpdesk.ticket.updated', 'HelpdeskTicket', ticket.id)
            if (
                input.status &&
                input.status !== existing.status &&
                (input.status === 'RESOLVED' || input.status === 'CLOSED')
            ) {
                await notifyHelpdeskRequester(database, env, context.organizationId, ticket.id, input.status).catch(
                    (error: unknown) =>
                        requestLogError(
                            app,
                            error instanceof Error ? error : new Error('Helpdesk requester notification failed')
                        )
                )
            }
            return ticket
        }
    )

    app.post<{ Params: { organizationId: string; ticketId: string } }>(
        '/api/v1/organizations/:organizationId/helpdesk/tickets/:ticketId/comments',
        { preHandler: createTenantContextMiddleware(database) },
        async (request, reply) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'helpdesk.comment')
            const input = helpdeskCommentSchema.parse(request.body)
            const ticket = await database.helpdeskTicket.findFirst({
                where: {
                    id: request.params.ticketId,
                    organizationId: context.organizationId,
                    ...confidentialTicketScope(context),
                },
                select: { id: true, sourceMessageId: true },
            })
            if (!ticket) throw new TenantContextError(404, 'Helpdesk ticket not found')
            const comment = await database.helpdeskTicketComment.create({
                data: {
                    organizationId: context.organizationId,
                    ticketId: ticket.id,
                    authorUserId: context.userId,
                    body: input.body,
                    isInternal: input.isInternal,
                },
                include: { author: { select: { id: true, name: true, email: true } } },
            })
            await writeAudit(database, context, 'helpdesk.ticket.comment.created', 'HelpdeskTicketComment', comment.id)
            if (!input.isInternal && ticket.sourceMessageId)
                await sendHelpdeskRequesterMessage(
                    database,
                    env,
                    context.organizationId,
                    ticket.id,
                    input.body,
                    'helpdesk.requester.replied'
                ).catch((error: unknown) =>
                    requestLogError(app, error instanceof Error ? error : new Error('Helpdesk requester reply failed'))
                )
            return reply.code(201).send(comment)
        }
    )

    app.get<{ Params: { organizationId: string }; Querystring: { status?: string; limit?: string } }>(
        '/api/v1/organizations/:organizationId/conversations',
        { preHandler: createTenantContextMiddleware(database) },
        async (request) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'conversations.read')
            const query = conversationQuerySchema.parse(request.query)
            return database.conversation.findMany({
                where: { organizationId: context.organizationId, ...(query.status ? { status: query.status } : {}) },
                include: {
                    contact: { select: { id: true, externalId: true, name: true, phone: true } },
                    channelAccount: { select: { id: true, provider: true, externalId: true, displayName: true } },
                    assignedUser: { select: { id: true, name: true, email: true } },
                    messages: {
                        orderBy: { createdAt: 'desc' },
                        take: 1,
                        select: { id: true, direction: true, status: true, text: true, createdAt: true },
                    },
                },
                orderBy: { lastMessageAt: 'desc' },
                take: query.limit,
            })
        }
    )

    app.get<{ Params: { organizationId: string; conversationId: string } }>(
        '/api/v1/organizations/:organizationId/conversations/:conversationId',
        { preHandler: createTenantContextMiddleware(database) },
        async (request) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'conversations.read')
            const conversation = await database.conversation.findFirst({
                where: { id: request.params.conversationId, organizationId: context.organizationId },
                include: {
                    contact: true,
                    channelAccount: { select: { id: true, provider: true, externalId: true, displayName: true } },
                    assignedUser: { select: { id: true, name: true, email: true } },
                    messages: { orderBy: { createdAt: 'asc' } },
                },
            })
            if (!conversation) throw new TenantContextError(404, 'Conversation not found')
            return conversation
        }
    )

    app.get<{ Params: { organizationId: string } }>(
        '/api/v1/organizations/:organizationId/message-templates',
        { preHandler: createTenantContextMiddleware(database) },
        async (request) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'channels.manage')
            return database.messageTemplate.findMany({
                where: { organizationId: context.organizationId },
                orderBy: [{ friendlyName: 'asc' }, { version: 'desc' }],
            })
        }
    )

    app.post<{ Params: { organizationId: string } }>(
        '/api/v1/organizations/:organizationId/message-templates',
        { preHandler: createTenantContextMiddleware(database) },
        async (request, reply) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'channels.manage')
            const input = messageTemplateInputSchema.parse(request.body)
            const template = await database.messageTemplate.create({
                data: { organizationId: context.organizationId, ...input },
            })
            await writeAudit(database, context, 'message_template.created', 'MessageTemplate', template.id)
            return reply.code(201).send(template)
        }
    )

    app.post<{ Params: { organizationId: string; templateId: string } }>(
        '/api/v1/organizations/:organizationId/message-templates/:templateId/sync',
        { preHandler: createTenantContextMiddleware(database) },
        async (request) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'channels.manage')
            const template = await database.messageTemplate.findFirst({
                where: { id: request.params.templateId, organizationId: context.organizationId },
            })
            if (!template) throw new TenantContextError(404, 'Message template not found')
            const provider = resolveMessagingProvider(
                await requireOrganizationChannel(database, context.organizationId),
                env
            )
            const approval = await provider.fetchTemplateApproval(templateRef(template))
            const updated = await database.messageTemplate.update({
                where: { id: template.id },
                data: { status: mapTemplateStatus(approval.status), rejectionReason: approval.rejectionReason ?? null },
            })
            await writeAudit(database, context, 'message_template.synced', 'MessageTemplate', updated.id)
            return updated
        }
    )

    app.post<{ Params: { organizationId: string; templateId: string } }>(
        '/api/v1/organizations/:organizationId/message-templates/:templateId/submit',
        { preHandler: createTenantContextMiddleware(database) },
        async (request) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'channels.manage')
            const template = await database.messageTemplate.findFirst({
                where: { id: request.params.templateId, organizationId: context.organizationId },
            })
            if (!template) throw new TenantContextError(404, 'Message template not found')
            const provider = resolveMessagingProvider(
                await requireOrganizationChannel(database, context.organizationId),
                env
            )
            if (!isTemplateSubmittingProvider(provider))
                throw new TenantContextError(
                    400,
                    `Template submission is not supported for ${provider.name}; register the template in the provider console`
                )
            const submission = await provider.submitTemplateApproval(templateRef(template), template.category)
            const updated = await database.messageTemplate.update({
                where: { id: template.id },
                data: {
                    status: mapTemplateStatus(submission.status),
                    rejectionReason: submission.rejectionReason ?? null,
                },
            })
            await writeAudit(database, context, 'message_template.submitted', 'MessageTemplate', updated.id)
            return updated
        }
    )

    app.patch<{ Params: { organizationId: string; conversationId: string } }>(
        '/api/v1/organizations/:organizationId/conversations/:conversationId/handoff',
        { preHandler: createTenantContextMiddleware(database) },
        async (request) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'conversations.manage')
            const input = handoffInputSchema.parse(request.body)
            const conversation = await database.conversation.findFirst({
                where: { id: request.params.conversationId, organizationId: context.organizationId },
                select: { id: true },
            })
            if (!conversation) throw new TenantContextError(404, 'Conversation not found')
            if (
                input.assignedUserId &&
                !(await database.organizationMembership.findFirst({
                    where: { organizationId: context.organizationId, userId: input.assignedUserId, status: 'ACTIVE' },
                    select: { id: true },
                }))
            ) {
                throw new TenantContextError(404, 'The assigned user is not an active organization member')
            }
            const data: { status: 'ACTIVE' | 'HANDED_OFF' | 'CLOSED'; assignedUserId?: string | null } = {
                status: input.status,
            }
            if (input.assignedUserId !== undefined) data.assignedUserId = input.assignedUserId
            const updated = await database.conversation.update({
                where: { id: conversation.id },
                data,
                include: { assignedUser: { select: { id: true, name: true, email: true } } },
            })
            await writeAudit(
                database,
                context,
                input.status === 'HANDED_OFF' ? 'conversation.handoff.requested' : 'conversation.status.updated',
                'Conversation',
                updated.id
            )
            return updated
        }
    )

    app.post<{ Params: { organizationId: string; conversationId: string } }>(
        '/api/v1/organizations/:organizationId/conversations/:conversationId/messages',
        { preHandler: createTenantContextMiddleware(database) },
        async (request, reply) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'messages.send')
            const conversation = await database.conversation.findFirst({
                where: { id: request.params.conversationId, organizationId: context.organizationId },
                include: { contact: true, channelAccount: true },
            })
            if (!conversation) throw new TenantContextError(404, 'Conversation not found')
            const input = messageInputSchema.parse(request.body)
            const provider = resolveMessagingProvider(conversation.channelAccount, env)
            const template = input.templateId
                ? await database.messageTemplate.findFirst({
                      where: { id: input.templateId, organizationId: context.organizationId, status: 'APPROVED' },
                  })
                : null
            if (input.templateId && !template)
                throw new TenantContextError(404, 'The selected message template is not approved for this organization')
            if (!template) assertWhatsAppFreeformAllowed(conversation.lastInboundAt)
            const sent = template
                ? await provider.sendTemplate({
                      accountExternalId: conversation.channelAccount.externalId,
                      recipientExternalId: conversation.contact.externalId,
                      template: templateRef(template),
                      variables: input.variables,
                  })
                : await provider.sendText({
                      accountExternalId: conversation.channelAccount.externalId,
                      recipientExternalId: conversation.contact.externalId,
                      text: input.text!,
                      replyToExternalId: input.replyToExternalId,
                  })
            const messageText = input.text ?? `[Template: ${template?.friendlyName}]`
            const message = await database.$transaction([
                database.message.create({
                    data: {
                        organizationId: context.organizationId,
                        conversationId: conversation.id,
                        externalId: sent.externalMessageId,
                        direction: 'OUTBOUND',
                        status: 'SENT',
                        messageType: template ? 'template' : 'text',
                        text: messageText,
                        metadata: {
                            source: 'inbox',
                            actorUserId: context.userId,
                            ...(template
                                ? {
                                      templateId: template.id,
                                      contentSid: template.contentSid,
                                      variables: input.variables ?? {},
                                  }
                                : {}),
                        },
                    },
                }),
                database.conversation.update({ where: { id: conversation.id }, data: { lastMessageAt: new Date() } }),
            ])
            await writeAudit(database, context, 'conversation.message.sent', 'Message', message[0].id)
            return reply.code(201).send(message[0])
        }
    )

    app.post('/webhooks/twilio', async (request, reply) => {
        if (env.NODE_ENV === 'production' && !env.TWILIO_AUTH_TOKEN)
            throw new TenantContextError(503, 'Twilio webhook verification is not configured')
        const payload = request.body as Record<string, string>
        const protocol = headerValue(request.headers['x-forwarded-proto']) ?? 'http'
        const host = headerValue(request.headers.host)
        if (
            !host ||
            (env.TWILIO_AUTH_TOKEN &&
                !validateTwilioSignature(
                    env.TWILIO_AUTH_TOKEN,
                    headerValue(request.headers['x-twilio-signature']),
                    `${protocol}://${host}${request.url}`,
                    payload
                ))
        ) {
            throw new TenantContextError(401, 'Invalid Twilio webhook signature')
        }
        // Parsing needs no credentials; the tenant is resolved from the parsed payload.
        const provider = new TwilioProvider({ accountSid: '', authToken: '', from: env.TWILIO_WHATSAPP_FROM })
        const statusUpdate = provider.parseStatus(payload)
        if (statusUpdate)
            return reply.code(202).send({
                accepted: true,
                processed: (await processProviderStatus(database, 'twilio', statusUpdate)) ? 1 : 0,
            })
        const processed = await processInboundMessages(database, inboundQueue, provider.parseInbound(payload), payload)
        return reply.code(202).send({ accepted: true, processed })
    })

    app.get('/webhooks/meta', async (request, reply) => {
        const query = request.query as Record<string, string | undefined>
        if (!env.META_WEBHOOK_VERIFY_TOKEN)
            throw new TenantContextError(503, 'Meta webhook verification is not configured')
        if (query['hub.mode'] !== 'subscribe' || query['hub.verify_token'] !== env.META_WEBHOOK_VERIFY_TOKEN) {
            throw new TenantContextError(403, 'Invalid Meta webhook verification request')
        }
        return reply
            .code(200)
            .type('text/plain')
            .send(query['hub.challenge'] ?? '')
    })

    app.post('/webhooks/meta', async (request, reply) => {
        if (!env.META_APP_SECRET) throw new TenantContextError(503, 'Meta webhook verification is not configured')
        // Verify the app-level signature over the exact received bytes BEFORE reading
        // any tenant identifier out of the body.
        const rawBody = (request as { rawBody?: string }).rawBody
        if (
            !rawBody ||
            !verifyMetaSignature(env.META_APP_SECRET, headerValue(request.headers['x-hub-signature-256']), rawBody)
        ) {
            throw new TenantContextError(401, 'Invalid Meta webhook signature')
        }
        const payload = request.body
        const provider = new MetaProvider({ accessToken: '', phoneNumberId: '' })
        const statusUpdate = provider.parseStatus(payload)
        if (statusUpdate)
            return reply.code(202).send({
                accepted: true,
                processed: (await processProviderStatus(database, 'meta', statusUpdate)) ? 1 : 0,
            })
        const processed = await processInboundMessages(database, inboundQueue, provider.parseInbound(payload), payload)
        return reply.code(202).send({ accepted: true, processed })
    })

    // Provisioning endpoint, not public signup. There is no self-serve registration,
    // so this stays closed unless an operator sets PLATFORM_BOOTSTRAP_TOKEN.
    app.post('/api/v1/users', async (request, reply) => {
        // Checked before any I/O so the disabled case (the production posture) costs nothing.
        if (!env.PLATFORM_BOOTSTRAP_TOKEN) throw new TenantContextError(403, 'User provisioning is disabled')
        if (!(await allowRateLimit(`users:create:${request.ip}`, 10, 60)))
            throw new TenantContextError(429, 'Too many provisioning attempts')
        const presented = getHeaderValue(request.headers, 'x-bootstrap-token') ?? ''
        if (!timingSafeEqualString(presented, env.PLATFORM_BOOTSTRAP_TOKEN))
            throw new TenantContextError(403, 'User provisioning is disabled')
        const input = userInputSchema.parse(request.body)
        const user = await database.user.create({
            data: {
                email: input.email.toLowerCase(),
                name: input.name,
                passwordHash: await hashPassword(input.password),
            },
            select: { id: true, email: true, name: true, createdAt: true },
        })
        return reply.code(201).send(user)
    })

    app.get(
        '/api/v1/users/me/organizations',
        { preHandler: createAuthenticatedUserMiddleware(database) },
        async (request) => {
            const userId = request.authUserId
            if (!userId) throw new TenantContextError(401, 'A valid session is required')
            return database.organizationMembership.findMany({
                where: { userId },
                select: {
                    id: true,
                    status: true,
                    organization: { select: { id: true, name: true, slug: true } },
                    role: { select: { name: true } },
                },
                orderBy: { createdAt: 'asc' },
            })
        }
    )

    app.post(
        '/api/v1/organizations',
        { preHandler: createAuthenticatedUserMiddleware(database) },
        async (request, reply) => {
            const userId = request.authUserId
            if (!userId) throw new TenantContextError(401, 'A valid session is required')
            const input = organizationInputSchema.parse(request.body)
            const owner = await database.user.findUnique({ where: { id: userId }, select: { id: true } })
            if (!owner) throw new TenantContextError(403, 'The authenticated user does not exist')

            const organization = await database.$transaction(async (transaction) => {
                const createdOrganization = await transaction.organization.create({ data: input })
                const ownerRole = await transaction.role.create({
                    data: { organizationId: createdOrganization.id, name: 'OWNER', isSystem: true },
                })
                await transaction.organizationMembership.create({
                    data: { userId, organizationId: createdOrganization.id, roleId: ownerRole.id, status: 'ACTIVE' },
                })
                await transaction.auditLog.create({
                    data: {
                        organizationId: createdOrganization.id,
                        actorUserId: userId,
                        action: 'organization.created',
                        entityType: 'Organization',
                        entityId: createdOrganization.id,
                    },
                })
                return createdOrganization
            })
            await ensureOrganizationBilling(database, organization.id)

            return reply.code(201).send(organization)
        }
    )

    app.post('/api/v1/auth/login', async (request, reply) => {
        if (!(await allowRateLimit(`auth:login:${request.ip}`, 10, 60, true)))
            throw new TenantContextError(429, 'Too many login attempts')
        const input = loginInputSchema.parse(request.body)
        const user = await database.user.findUnique({ where: { email: input.email.toLowerCase() } })
        if (!user || !(await verifyPassword(input.password, user.passwordHash))) {
            throw new TenantContextError(401, 'Invalid email or password')
        }
        const token = createOpaqueToken()
        await database.session.create({
            data: {
                userId: user.id,
                tokenHash: hashOpaqueToken(token),
                expiresAt: new Date(Date.now() + SESSION_TTL_MS),
            },
        })
        setSessionCookie(reply, token)
        return { user: { id: user.id, email: user.email, name: user.name } }
    })

    app.post('/api/v1/auth/refresh', async (request, reply) => {
        const token = getSessionToken(request.headers)
        if (!token) throw new TenantContextError(401, 'A valid session is required')
        const session = await database.session.findFirst({
            where: { tokenHash: hashOpaqueToken(token), revokedAt: null, expiresAt: { gt: new Date() } },
            include: { user: { select: { id: true, email: true, name: true } } },
        })
        if (!session) throw new TenantContextError(401, 'The session is invalid or expired')
        const nextToken = createOpaqueToken()
        await database.$transaction([
            database.session.update({ where: { id: session.id }, data: { revokedAt: new Date() } }),
            database.session.create({
                data: {
                    userId: session.userId,
                    tokenHash: hashOpaqueToken(nextToken),
                    expiresAt: new Date(Date.now() + SESSION_TTL_MS),
                },
            }),
        ])
        setSessionCookie(reply, nextToken)
        return { user: session.user }
    })

    app.post('/api/v1/auth/logout', async (request, reply) => {
        const token = getSessionToken(request.headers)
        if (token)
            await database.session.updateMany({
                where: { tokenHash: hashOpaqueToken(token), revokedAt: null },
                data: { revokedAt: new Date() },
            })
        clearSessionCookie(reply)
        return { success: true }
    })

    app.post('/api/v1/auth/password-reset/request', async (request) => {
        if (!(await allowRateLimit(`auth:reset:${request.ip}`, 5, 60, true)))
            throw new TenantContextError(429, 'Too many reset requests')
        const input = resetRequestSchema.parse(request.body)
        const user = await database.user.findUnique({
            where: { email: input.email.toLowerCase() },
            select: { id: true },
        })
        if (!user) return { accepted: true }
        const token = createOpaqueToken()
        await database.passwordResetToken.create({
            data: {
                userId: user.id,
                tokenHash: hashOpaqueToken(token),
                expiresAt: new Date(Date.now() + RESET_TOKEN_TTL_MS),
            },
        })
        if (process.env.NODE_ENV === 'test') return { accepted: true, resetToken: token }
        try {
            await sendPasswordResetEmail({ to: input.email.toLowerCase(), token })
        } catch (error) {
            requestLogError(app, error instanceof Error ? error : new Error('Password reset email failed'))
            if (process.env.NODE_ENV === 'production')
                throw new TenantContextError(503, 'Password reset delivery is temporarily unavailable')
        }
        return { accepted: true }
    })

    app.post('/api/v1/auth/password-reset/confirm', async (request) => {
        const input = resetConfirmSchema.parse(request.body)
        const resetToken = await database.passwordResetToken.findFirst({
            where: { tokenHash: hashOpaqueToken(input.token), usedAt: null, expiresAt: { gt: new Date() } },
            select: { id: true, userId: true },
        })
        if (!resetToken) throw new TenantContextError(400, 'The reset token is invalid or expired')
        const passwordHash = await hashPassword(input.password)
        await database.$transaction([
            database.user.update({ where: { id: resetToken.userId }, data: { passwordHash } }),
            database.passwordResetToken.update({ where: { id: resetToken.id }, data: { usedAt: new Date() } }),
            database.session.updateMany({
                where: { userId: resetToken.userId, revokedAt: null },
                data: { revokedAt: new Date() },
            }),
        ])
        return { success: true }
    })

    app.get<{ Params: { organizationId: string } }>(
        '/api/v1/organizations/:organizationId',
        { preHandler: createTenantContextMiddleware(database) },
        async (request) => {
            const context = request.tenantContext
            if (!context) throw new TenantContextError(401, 'Tenant context was not established')
            assertOrganizationAccess(contextAccess(context), request.params.organizationId)
            assertPermission(contextAccess(context), 'organizations.read')
            return database.organization.findFirst({
                where: { id: context.organizationId },
                select: { id: true, name: true, slug: true, createdAt: true },
            })
        }
    )

    app.get<{ Params: { organizationId: string } }>(
        '/api/v1/organizations/:organizationId/export',
        { preHandler: createTenantContextMiddleware(database) },
        async (request) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'organizations.manage')
            const organizationId = context.organizationId
            const [
                organization,
                memberships,
                contacts,
                conversations,
                messages,
                channelAccounts,
                helpdeskTickets,
                crmDeals,
                appointments,
                restaurantOrders,
            ] = await Promise.all([
                database.organization.findUniqueOrThrow({ where: { id: organizationId } }),
                database.organizationMembership.findMany({
                    where: { organizationId },
                    include: { user: { select: { email: true, name: true } }, role: true },
                }),
                database.contact.findMany({ where: { organizationId } }),
                database.conversation.findMany({ where: { organizationId } }),
                database.message.findMany({ where: { organizationId } }),
                database.channelAccount.findMany({
                    where: { organizationId },
                    select: { id: true, provider: true, displayName: true, isActive: true, createdAt: true },
                }),
                database.helpdeskTicket.findMany({ where: { organizationId } }),
                database.crmDeal.findMany({ where: { organizationId } }),
                database.receptionistAppointment.findMany({ where: { organizationId } }),
                database.restaurantOrder.findMany({ where: { organizationId } }),
            ])
            await writeAudit(database, context, 'organization.exported', 'Organization', organizationId)
            return {
                exportedAt: new Date().toISOString(),
                organization,
                memberships,
                contacts,
                conversations,
                messages,
                channelAccounts,
                helpdeskTickets,
                crmDeals,
                appointments,
                restaurantOrders,
            }
        }
    )

    app.delete<{ Params: { organizationId: string }; Body: { confirmSlug: string } }>(
        '/api/v1/organizations/:organizationId',
        { preHandler: createTenantContextMiddleware(database) },
        async (request, reply) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'organizations.manage')
            const organization = await database.organization.findUniqueOrThrow({
                where: { id: context.organizationId },
            })
            const { confirmSlug } = organizationDeleteInputSchema.parse(request.body)
            if (confirmSlug !== organization.slug)
                throw new TenantContextError(400, 'confirmSlug must match the organization slug to delete it')
            await database.organization.delete({ where: { id: organization.id } })
            console.log(`Organization deleted: ${organization.id} (${organization.slug}) by user ${context.userId}`)
            return reply.code(204).send()
        }
    )

    app.get<{ Params: { organizationId: string } }>(
        '/api/v1/organizations/:organizationId/branches',
        { preHandler: createTenantContextMiddleware(database) },
        async (request) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'branches.read')
            return database.branch.findMany({
                where: { organizationId: context.organizationId },
                orderBy: { name: 'asc' },
            })
        }
    )

    app.post<{ Params: { organizationId: string } }>(
        '/api/v1/organizations/:organizationId/branches',
        { preHandler: createTenantContextMiddleware(database) },
        async (request, reply) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'branches.manage')
            const branch = await database.branch.create({
                data: { organizationId: context.organizationId, ...branchInputSchema.parse(request.body) },
            })
            await writeAudit(database, context, 'branch.created', 'Branch', branch.id)
            return reply.code(201).send(branch)
        }
    )

    app.get<{ Params: { organizationId: string } }>(
        '/api/v1/organizations/:organizationId/roles',
        { preHandler: createTenantContextMiddleware(database) },
        async (request) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'roles.read')
            return database.role.findMany({
                where: { organizationId: context.organizationId },
                include: { permissions: { include: { permission: true } } },
                orderBy: { name: 'asc' },
            })
        }
    )

    app.post<{ Params: { organizationId: string } }>(
        '/api/v1/organizations/:organizationId/roles',
        { preHandler: createTenantContextMiddleware(database) },
        async (request, reply) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'roles.manage')
            const input = roleInputSchema.parse(request.body)
            const role = await database.$transaction(async (transaction) => {
                const created = await transaction.role.create({
                    data: { organizationId: context.organizationId, name: input.name },
                })
                for (const key of input.permissions) {
                    const permission = await transaction.permission.upsert({
                        where: { key },
                        update: {},
                        create: { key },
                    })
                    await transaction.rolePermission.create({
                        data: { roleId: created.id, permissionId: permission.id },
                    })
                }
                return transaction.role.findUniqueOrThrow({
                    where: { id: created.id },
                    include: { permissions: { include: { permission: true } } },
                })
            })
            await writeAudit(database, context, 'role.created', 'Role', role.id)
            return reply.code(201).send(role)
        }
    )

    app.get<{ Params: { organizationId: string } }>(
        '/api/v1/organizations/:organizationId/permissions',
        { preHandler: createTenantContextMiddleware(database) },
        async (request) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'roles.read')
            return database.permission.findMany({ orderBy: { key: 'asc' } })
        }
    )

    app.get<{ Params: { organizationId: string } }>(
        '/api/v1/organizations/:organizationId/entitlements',
        { preHandler: createTenantContextMiddleware(database) },
        async (request) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'organizations.read')
            return database.entitlement.findMany({
                where: { organizationId: context.organizationId },
                orderBy: { key: 'asc' },
            })
        }
    )

    app.put<{ Params: { organizationId: string; key: string } }>(
        '/api/v1/organizations/:organizationId/entitlements/:key',
        { preHandler: createTenantContextMiddleware(database) },
        async (request) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'organizations.manage')
            const input = entitlementInputSchema.parse(request.body)
            const entitlement = await database.entitlement.upsert({
                where: { organizationId_key: { organizationId: context.organizationId, key: request.params.key } },
                update: input,
                create: {
                    organizationId: context.organizationId,
                    key: request.params.key,
                    enabled: input.enabled,
                    expiresAt: input.expiresAt ?? null,
                },
            })
            await writeAudit(database, context, 'entitlement.updated', 'Entitlement', entitlement.id)
            return entitlement
        }
    )

    app.get<{ Params: { organizationId: string } }>(
        '/api/v1/organizations/:organizationId/feature-flags',
        { preHandler: createTenantContextMiddleware(database) },
        async (request) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'organizations.read')
            return database.featureFlag.findMany({
                where: { organizationId: context.organizationId },
                orderBy: { key: 'asc' },
            })
        }
    )

    app.put<{ Params: { organizationId: string; key: string } }>(
        '/api/v1/organizations/:organizationId/feature-flags/:key',
        { preHandler: createTenantContextMiddleware(database) },
        async (request) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'organizations.manage')
            const input = featureFlagInputSchema.parse(request.body)
            const flag = await database.featureFlag.upsert({
                where: { organizationId_key: { organizationId: context.organizationId, key: request.params.key } },
                update: input,
                create: {
                    organizationId: context.organizationId,
                    key: request.params.key,
                    enabled: input.enabled,
                    description: input.description ?? null,
                },
            })
            await writeAudit(database, context, 'feature_flag.updated', 'FeatureFlag', flag.id)
            return flag
        }
    )

    app.get<{ Params: { organizationId: string } }>(
        '/api/v1/organizations/:organizationId/memberships',
        { preHandler: createTenantContextMiddleware(database) },
        async (request) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'memberships.read')
            return database.organizationMembership.findMany({
                where: { organizationId: context.organizationId },
                select: {
                    id: true,
                    status: true,
                    createdAt: true,
                    user: { select: { id: true, email: true, name: true } },
                    role: { select: { id: true, name: true } },
                },
                orderBy: { createdAt: 'asc' },
            })
        }
    )

    app.post<{ Params: { organizationId: string } }>(
        '/api/v1/organizations/:organizationId/memberships',
        { preHandler: createTenantContextMiddleware(database) },
        async (request, reply) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'memberships.manage')
            const input = membershipInputSchema.parse(request.body)
            const [user, role] = await Promise.all([
                database.user.findUnique({
                    where: { email: input.email.toLowerCase() },
                    select: { id: true, email: true, name: true },
                }),
                database.role.findFirst({
                    where: { id: input.roleId, organizationId: context.organizationId },
                    select: { id: true, name: true },
                }),
            ])
            if (!user) throw new TenantContextError(404, 'Create the user account before inviting them')
            if (!role) throw new TenantContextError(404, 'The selected role does not belong to this organization')
            const membership = await database.organizationMembership.upsert({
                where: { userId_organizationId: { userId: user.id, organizationId: context.organizationId } },
                update: { roleId: role.id, status: 'INVITED' },
                create: { userId: user.id, organizationId: context.organizationId, roleId: role.id, status: 'INVITED' },
                select: {
                    id: true,
                    status: true,
                    user: { select: { id: true, email: true, name: true } },
                    role: { select: { id: true, name: true } },
                },
            })
            await writeAudit(database, context, 'membership.invited', 'OrganizationMembership', membership.id)
            return reply.code(201).send(membership)
        }
    )

    app.patch<{ Params: { organizationId: string; membershipId: string } }>(
        '/api/v1/organizations/:organizationId/memberships/:membershipId',
        { preHandler: createTenantContextMiddleware(database) },
        async (request) => {
            const context = requireTenant(request)
            authorize(context, request.params.organizationId, 'memberships.manage')
            const input = membershipUpdateSchema.parse(request.body)
            if (
                input.roleId &&
                !(await database.role.findFirst({
                    where: { id: input.roleId, organizationId: context.organizationId },
                    select: { id: true },
                }))
            ) {
                throw new TenantContextError(404, 'The selected role does not belong to this organization')
            }
            const existing = await database.organizationMembership.findFirst({
                where: { id: request.params.membershipId, organizationId: context.organizationId },
                select: { id: true },
            })
            if (!existing) throw new TenantContextError(404, 'Membership not found')
            const membership = await database.organizationMembership.update({
                where: { id: existing.id },
                data: input,
                select: {
                    id: true,
                    status: true,
                    user: { select: { id: true, email: true, name: true } },
                    role: { select: { id: true, name: true } },
                },
            })
            await writeAudit(database, context, 'membership.updated', 'OrganizationMembership', membership.id)
            return membership
        }
    )

    app.setErrorHandler((error, _request, reply) => {
        if (error instanceof TenantContextError || error instanceof AuthorizationError) {
            return reply.code(error.statusCode).send({ error: error.message })
        }
        if (error instanceof BookingConflictError) return reply.code(error.statusCode).send({ error: error.message })
        if (error instanceof RestaurantOrderError) return reply.code(error.statusCode).send({ error: error.message })
        if (error instanceof BillingError) return reply.code(error.statusCode).send({ error: error.message })
        if (error instanceof ProviderConfigError) {
            requestLogError(app, error)
            return reply.code(error.statusCode).send({ error: error.message, code: 'PROVIDER_NOT_CONFIGURED' })
        }
        if (error instanceof z.ZodError)
            return reply.code(400).send({ error: 'Invalid request', details: error.flatten() })
        if (error instanceof Error && 'code' in error && error.code === 'WHATSAPP_TEMPLATE_REQUIRED')
            return reply.code(400).send({ error: error.message, code: error.code })
        if (error instanceof Error && 'code' in error && error.code === 'P2002') {
            return reply.code(409).send({ error: 'Resource already exists' })
        }
        requestLogError(app, error instanceof Error ? error : new Error('Unknown API error'))
        return reply.code(500).send({ error: 'Internal server error' })
    })

    return app
}

async function processInboundMessages(
    database: PrismaClient,
    inboundQueue: InboundMessageQueue | undefined,
    messages: InboundMessage[],
    requestPayload: unknown
): Promise<number> {
    let processed = 0
    for (const message of messages) {
        const account = await database.channelAccount.findFirst({
            where: {
                provider: message.provider,
                externalId: { in: providerAccountExternalIds(message.provider, message.accountExternalId) },
                isActive: true,
            },
            select: { id: true, organizationId: true },
        })
        if (!account) continue
        const payload = JSON.parse(JSON.stringify(requestPayload)) as object
        let inboundJob: InboundMessageJob | undefined
        await database.$transaction(
            async (transaction) => {
                const delivery = await transaction.webhookDelivery.upsert({
                    where: {
                        provider_externalId: { provider: message.provider, externalId: message.externalMessageId },
                    },
                    update: {},
                    create: {
                        provider: message.provider,
                        externalId: message.externalMessageId,
                        organizationId: account.organizationId,
                        channelAccountId: account.id,
                        payload,
                    },
                    select: { processedAt: true },
                })
                if (delivery.processedAt) return
                const contact = await transaction.contact.upsert({
                    where: {
                        organizationId_externalId: {
                            organizationId: account.organizationId,
                            externalId: message.senderExternalId,
                        },
                    },
                    update: { name: message.senderName },
                    create: {
                        organizationId: account.organizationId,
                        externalId: message.senderExternalId,
                        name: message.senderName,
                    },
                })
                const conversation = await transaction.conversation.upsert({
                    where: {
                        channelAccountId_externalId: {
                            channelAccountId: account.id,
                            externalId: message.conversationExternalId,
                        },
                    },
                    update: {
                        contactId: contact.id,
                        lastMessageAt: message.receivedAt,
                        lastInboundAt: message.receivedAt,
                    },
                    create: {
                        organizationId: account.organizationId,
                        channelAccountId: account.id,
                        contactId: contact.id,
                        externalId: message.conversationExternalId,
                        lastMessageAt: message.receivedAt,
                        lastInboundAt: message.receivedAt,
                    },
                })
                const storedMessage = await transaction.message.upsert({
                    where: {
                        conversationId_externalId: {
                            conversationId: conversation.id,
                            externalId: message.externalMessageId,
                        },
                    },
                    update: {},
                    create: {
                        organizationId: account.organizationId,
                        conversationId: conversation.id,
                        externalId: message.externalMessageId,
                        direction: 'INBOUND',
                        text: message.content.text,
                        metadata: {
                            senderExternalId: message.senderExternalId,
                            senderName: message.senderName ?? null,
                        },
                    },
                    select: { id: true },
                })
                await transaction.auditLog.create({
                    data: {
                        organizationId: account.organizationId,
                        actorUserId: null,
                        action: 'conversation.message.received',
                        entityType: 'Message',
                        entityId: storedMessage.id,
                        metadata: { provider: message.provider },
                    },
                })
                inboundJob = {
                    organizationId: account.organizationId,
                    channelAccountId: account.id,
                    conversationId: conversation.id,
                    messageId: storedMessage.id,
                }
                if (!inboundQueue) {
                    await transaction.webhookDelivery.update({
                        where: {
                            provider_externalId: { provider: message.provider, externalId: message.externalMessageId },
                        },
                        data: { processedAt: new Date() },
                    })
                    processed += 1
                }
            },
            { timeout: 15_000 }
        )
        if (inboundQueue && inboundJob) {
            await inboundQueue.queue.add('inbound-message', inboundJob, {
                jobId: inboundJob.messageId,
                attempts: 3,
                removeOnComplete: 100,
                removeOnFail: 1000,
            })
            await database.webhookDelivery.update({
                where: { provider_externalId: { provider: message.provider, externalId: message.externalMessageId } },
                data: { processedAt: new Date() },
            })
            processed += 1
        }
    }
    return processed
}

function requestLogError(app: FastifyInstance, error: Error): void {
    app.log.error({ err: error }, 'Unhandled API error')
    captureError(error, { service: 'api' })
}

function requireTenant(request: {
    tenantContext?: import('./middleware/tenant-context').TenantContext
}): import('./middleware/tenant-context').TenantContext {
    if (!request.tenantContext) throw new TenantContextError(401, 'Tenant context was not established')
    return request.tenantContext
}

async function requireSuperAdmin(database: PrismaClient, userId: string | undefined): Promise<void> {
    if (!userId) throw new TenantContextError(401, 'A valid session is required')
    const user = await database.user.findUnique({ where: { id: userId }, select: { isSuperAdmin: true } })
    if (!user?.isSuperAdmin) throw new AuthorizationError('Super admin access is required')
}

function contextAccess(context: import('./middleware/tenant-context').TenantContext): AccessContext {
    return { ...context, permissionKeys: context.permissionKeys as PermissionKey[] }
}

function headerValue(value: string | string[] | undefined): string | undefined {
    return Array.isArray(value) ? value[0] : value
}

function providerAccountExternalIds(provider: string, externalId: string): string[] {
    return provider === 'twilio' ? [externalId, `whatsapp:${externalId}`] : [externalId]
}

/** Permission that grants sight of every confidential ticket in an organization. */
const HELPDESK_CONFIDENTIAL_PERMISSION = 'helpdesk.confidential'

/**
 * Restricts confidential tickets to the people entitled to them: holders of
 * `helpdesk.confidential`, the requester, and the assigned agent. Returns a Prisma
 * filter fragment to spread into any ticket query, so a new read path inherits the
 * rule by using the same helper instead of reimplementing it.
 */
export function confidentialTicketScope(
    context: import('./middleware/tenant-context').TenantContext
): Prisma.HelpdeskTicketWhereInput {
    if (can(contextAccess(context), HELPDESK_CONFIDENTIAL_PERMISSION)) return {}
    return {
        OR: [{ isConfidential: false }, { requesterUserId: context.userId }, { assignedAgentId: context.userId }],
    }
}

/** Channel credentials are tenant secrets; they must never travel back out over the API. */
function redactChannelAccount<T extends { credentials?: unknown }>(
    channel: T
): Omit<T, 'credentials'> & { credentialsConfigured: boolean; credentialsEncrypted: boolean } {
    const { credentials, ...rest } = channel
    return {
        ...rest,
        credentialsConfigured: Object.keys((credentials ?? {}) as Record<string, unknown>).length > 0,
        credentialsEncrypted: isProtected(credentials),
    }
}

function toSlug(value: string): string {
    return value
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '')
}

function csvCell(value: unknown): string {
    return `"${String(value ?? '').replace(/"/g, '""')}"`
}

function mapTemplateStatus(status: string): 'DRAFT' | 'SUBMITTED' | 'APPROVED' | 'REJECTED' | 'PAUSED' {
    switch (status.toLowerCase()) {
        case 'approved':
            return 'APPROVED'
        case 'rejected':
            return 'REJECTED'
        case 'paused':
            return 'PAUSED'
        case 'received':
        case 'pending':
            return 'SUBMITTED'
        default:
            return 'DRAFT'
    }
}

async function processProviderStatus(
    database: PrismaClient,
    provider: MessagingProviderName,
    update: ProviderStatusUpdate
): Promise<boolean> {
    const status = mapProviderMessageStatus(update.status)
    if (!status) return false
    const account = await database.channelAccount.findFirst({
        where: {
            provider,
            externalId: { in: providerAccountExternalIds(provider, update.accountExternalId) },
            isActive: true,
        },
        select: { organizationId: true },
    })
    if (!account) return false
    return database.$transaction(async (transaction) => {
        const message = await transaction.message.findFirst({
            where: {
                organizationId: account.organizationId,
                externalId: update.externalMessageId,
                conversation: {
                    channelAccount: {
                        provider,
                        externalId: { in: providerAccountExternalIds(provider, update.accountExternalId) },
                    },
                },
            },
            select: { id: true, status: true, metadata: true },
        })
        if (
            !message ||
            message.status === 'FAILED' ||
            message.status === 'DELIVERED' ||
            messageStatusRank(status) < messageStatusRank(message.status)
        )
            return false
        try {
            await transaction.webhookDelivery.create({
                data: {
                    organizationId: account.organizationId,
                    provider: `${provider}-status`,
                    externalId: `${update.externalMessageId}:${update.status.toLowerCase()}`,
                    payload: update as Prisma.InputJsonValue,
                    processedAt: new Date(),
                },
            })
        } catch (error) {
            if (error instanceof Error && 'code' in error && error.code === 'P2002') return false
            throw error
        }
        const metadata =
            typeof message.metadata === 'object' && message.metadata !== null && !Array.isArray(message.metadata)
                ? (message.metadata as Record<string, unknown>)
                : {}
        await transaction.message.update({
            where: { id: message.id },
            data: {
                status,
                metadata: {
                    ...metadata,
                    providerStatus: update.status,
                    provider,
                    ...(update.errorCode ? { providerErrorCode: update.errorCode } : {}),
                    ...(update.errorMessage ? { providerErrorMessage: update.errorMessage } : {}),
                } as Prisma.InputJsonValue,
            },
        })
        return true
    })
}

/** Covers Twilio message statuses and Meta's `sent`/`delivered`/`read`/`failed`. */
function mapProviderMessageStatus(status: string): 'QUEUED' | 'SENT' | 'DELIVERED' | 'FAILED' | undefined {
    switch (status.toLowerCase()) {
        case 'accepted':
        case 'queued':
        case 'sending':
            return 'QUEUED'
        case 'sent':
            return 'SENT'
        case 'delivered':
        case 'read':
            return 'DELIVERED'
        case 'failed':
        case 'undelivered':
        case 'deleted':
        case 'canceled':
        case 'cancelled':
            return 'FAILED'
        default:
            return undefined
    }
}

function messageStatusRank(status: 'RECEIVED' | 'QUEUED' | 'SENT' | 'DELIVERED' | 'FAILED'): number {
    return { RECEIVED: 0, QUEUED: 1, SENT: 2, DELIVERED: 3, FAILED: 4 }[status]
}

/** Approved template used for ticket updates sent outside the WhatsApp service window. */
const HELPDESK_TICKET_TEMPLATE = 'helpdesk_ticket_update'

export type RequesterNotificationChannel = 'whatsapp.freeform' | 'whatsapp.template' | 'email' | 'skip'

/**
 * Picks how a ticket update reaches the requester. Inside the 24-hour service window a
 * free-form WhatsApp reply is allowed; outside it, only an approved template, then email.
 * Returns 'skip' rather than throwing so a resolved ticket is never blocked by delivery.
 */
export function chooseRequesterNotificationChannel(input: {
    withinServiceWindow: boolean
    hasApprovedTemplate: boolean
    verifiedEmail?: string | null
    emailConfigured: boolean
}): RequesterNotificationChannel {
    if (input.withinServiceWindow) return 'whatsapp.freeform'
    if (input.hasApprovedTemplate) return 'whatsapp.template'
    if (input.verifiedEmail && input.emailConfigured) return 'email'
    return 'skip'
}

function toTwilioTemplateName(value: string): string {
    return (
        value
            .toLowerCase()
            .replace(/[^a-z0-9_]+/g, '_')
            .replace(/^_+|_+$/g, '')
            .slice(0, 512) || 'nuvrenta_template'
    )
}

/**
 * Both providers address the same stored template differently: Twilio by ContentSid,
 * Meta by the registered name and language in the tenant's WABA.
 */
function templateRef(template: { contentSid: string; friendlyName: string; language: string }): TemplateRef {
    return {
        contentSid: template.contentSid,
        name: toTwilioTemplateName(template.friendlyName),
        language: template.language,
    }
}

function isTemplateSubmittingProvider(provider: object): provider is TemplateSubmittingProvider {
    return typeof (provider as TemplateSubmittingProvider).submitTemplateApproval === 'function'
}

/**
 * Template management is scoped to a provider account, so an organization must have
 * an active channel before templates can be synced or submitted.
 */
async function requireOrganizationChannel(
    database: PrismaClient,
    organizationId: string
): Promise<ChannelAccountConfig> {
    const account = await database.channelAccount.findFirst({
        where: { organizationId, isActive: true },
        orderBy: { createdAt: 'asc' },
        select: { id: true, provider: true, externalId: true, credentials: true },
    })
    if (!account) throw new TenantContextError(400, 'No active messaging channel is configured for this organization')
    return account
}

async function resolveKnowledgeLinks(
    database: PrismaClient,
    organizationId: string,
    departmentId: string | null,
    categoryId: string | null
): Promise<{ departmentId: string | null; categoryId: string | null }> {
    let resolvedDepartmentId = departmentId
    if (
        departmentId &&
        !(await database.helpdeskDepartment.findFirst({
            where: { id: departmentId, organizationId },
            select: { id: true },
        }))
    )
        throw new TenantContextError(404, 'The selected Helpdesk department is invalid')
    if (categoryId) {
        const category = await database.helpdeskCategory.findFirst({
            where: { id: categoryId, organizationId, ...(departmentId ? { departmentId } : {}) },
            select: { id: true, departmentId: true },
        })
        if (!category) throw new TenantContextError(404, 'The selected Helpdesk category is invalid')
        resolvedDepartmentId ??= category.departmentId
    }
    return { departmentId: resolvedDepartmentId, categoryId }
}

async function notifyHelpdeskRequester(
    database: PrismaClient,
    env: ReturnType<typeof loadServerEnv>,
    organizationId: string,
    ticketId: string,
    status: 'RESOLVED' | 'CLOSED'
): Promise<void> {
    await sendHelpdeskRequesterMessage(
        database,
        env,
        organizationId,
        ticketId,
        undefined,
        'helpdesk.requester.notified',
        status
    )
}

async function sendHelpdeskRequesterMessage(
    database: PrismaClient,
    env: ReturnType<typeof loadServerEnv>,
    organizationId: string,
    ticketId: string,
    text: string | undefined,
    action: string,
    status?: 'RESOLVED' | 'CLOSED'
): Promise<void> {
    const ticket = await database.helpdeskTicket.findFirst({
        where: { id: ticketId, organizationId },
        select: { ticketNumber: true, sourceMessageId: true },
    })
    if (!ticket?.sourceMessageId) return
    const sourceMessage = await database.message.findFirst({
        where: { id: ticket.sourceMessageId, organizationId },
        include: {
            conversation: {
                include: { channelAccount: true, contact: { include: { verifiedUser: { select: { email: true } } } } },
            },
        },
    })
    if (!sourceMessage) return
    const messageText =
        text ??
        `Your support ticket ${ticket.ticketNumber} has been ${status === 'CLOSED' ? 'closed' : 'resolved'}. Reply if you still need help.`
    const conversation = sourceMessage.conversation
    const provider = resolveMessagingProvider(conversation.channelAccount, env)

    // Outside the 24-hour window a free-form reply is not permitted, so fall back to an
    // approved template, then to email. A resolved ticket must still reach the requester.
    const withinServiceWindow = isWithinWhatsAppServiceWindow(conversation.lastInboundAt)
    const approved = withinServiceWindow
        ? null
        : await database.messageTemplate.findFirst({
              where: { organizationId, friendlyName: HELPDESK_TICKET_TEMPLATE, language: 'en', status: 'APPROVED' },
              select: { contentSid: true, friendlyName: true, language: true },
          })
    const verifiedEmail = conversation.contact.verifiedUser?.email
    const deliveredVia = chooseRequesterNotificationChannel({
        withinServiceWindow,
        hasApprovedTemplate: Boolean(approved),
        verifiedEmail,
        emailConfigured: isEmailConfigured(),
    })

    let sent: { externalMessageId: string } | undefined
    if (deliveredVia === 'whatsapp.freeform') {
        sent = await provider.sendText({
            accountExternalId: conversation.channelAccount.externalId,
            recipientExternalId: conversation.contact.externalId,
            text: messageText,
        })
    } else if (deliveredVia === 'whatsapp.template' && approved) {
        sent = await provider.sendTemplate({
            accountExternalId: conversation.channelAccount.externalId,
            recipientExternalId: conversation.contact.externalId,
            template: templateRef(approved),
            variables: { '1': ticket.ticketNumber, '2': messageText },
        })
    } else if (deliveredVia === 'email' && verifiedEmail) {
        await sendHelpdeskTicketEmail({ to: verifiedEmail, ticketNumber: ticket.ticketNumber, message: messageText })
    } else {
        await database.auditLog.create({
            data: {
                organizationId,
                action: 'helpdesk.requester.notification_skipped',
                entityType: 'HelpdeskTicket',
                entityId: ticketId,
                metadata: {
                    status,
                    reason: verifiedEmail ? 'email_not_configured' : 'no_verified_email',
                    window: 'expired',
                },
            },
        })
        return
    }

    if (!sent) {
        await database.auditLog.create({
            data: {
                organizationId,
                action,
                entityType: 'HelpdeskTicket',
                entityId: ticketId,
                metadata: { status, deliveredVia },
            },
        })
        return
    }
    const externalMessageId = sent.externalMessageId
    await database.$transaction([
        database.message.upsert({
            where: {
                conversationId_externalId: {
                    conversationId: sourceMessage.conversationId,
                    externalId: externalMessageId,
                },
            },
            update: {},
            create: {
                organizationId,
                conversationId: sourceMessage.conversationId,
                externalId: externalMessageId,
                direction: 'OUTBOUND',
                status: 'SENT',
                text: messageText,
                metadata: { source: action, ticketId, deliveredVia },
            },
        }),
        database.auditLog.create({
            data: {
                organizationId,
                action,
                entityType: 'HelpdeskTicket',
                entityId: ticketId,
                metadata: { status, externalMessageId, deliveredVia },
            },
        }),
    ])
}

async function ensureOrganizationContact(
    database: PrismaClient,
    organizationId: string,
    contactId: string
): Promise<void> {
    const contact = await database.contact.findFirst({ where: { id: contactId, organizationId }, select: { id: true } })
    if (!contact) throw new TenantContextError(404, 'Contact not found')
}

async function ensureOrganizationUser(database: PrismaClient, organizationId: string, userId: string): Promise<void> {
    const membership = await database.organizationMembership.findFirst({
        where: { organizationId, userId, status: 'ACTIVE' },
        select: { id: true },
    })
    if (!membership) throw new TenantContextError(404, 'Organization user not found')
}

async function ensureCrmLinks(
    database: PrismaClient,
    organizationId: string,
    input: { leadId?: string | null; dealId?: string | null; contactId?: string | null }
): Promise<void> {
    const [lead, deal, contact] = await Promise.all([
        input.leadId
            ? database.crmLead.findFirst({ where: { id: input.leadId, organizationId }, select: { id: true } })
            : null,
        input.dealId
            ? database.crmDeal.findFirst({ where: { id: input.dealId, organizationId }, select: { id: true } })
            : null,
        input.contactId
            ? database.contact.findFirst({ where: { id: input.contactId, organizationId }, select: { id: true } })
            : null,
    ])
    if ((input.leadId && !lead) || (input.dealId && !deal) || (input.contactId && !contact))
        throw new TenantContextError(404, 'CRM link not found')
}

function authorize(
    context: import('./middleware/tenant-context').TenantContext,
    organizationId: string,
    permission: PermissionKey
): void {
    assertOrganizationAccess(contextAccess(context), organizationId)
    assertPermission(contextAccess(context), permission)
}

async function writeAudit(
    database: PrismaClient,
    context: import('./middleware/tenant-context').TenantContext,
    action: string,
    entityType: string,
    entityId: string
): Promise<void> {
    await database.auditLog.create({
        data: { organizationId: context.organizationId, actorUserId: context.userId, action, entityType, entityId },
    })
}

const CROSS_SITE_COOKIE_ATTRS = process.env.NODE_ENV === 'production' ? 'SameSite=None; Secure' : 'SameSite=Lax'

function setSessionCookie(reply: { header: (name: string, value: string) => unknown }, token: string): void {
    reply.header(
        'set-cookie',
        `${SESSION_COOKIE}=${token}; Max-Age=${SESSION_TTL_MS / 1000}; HttpOnly; Path=/; ${CROSS_SITE_COOKIE_ATTRS}`
    )
}

function clearSessionCookie(reply: { header: (name: string, value: string) => unknown }): void {
    reply.header('set-cookie', `${SESSION_COOKIE}=; Max-Age=0; HttpOnly; Path=/; ${CROSS_SITE_COOKIE_ATTRS}`)
}
