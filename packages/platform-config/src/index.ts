import { z } from 'zod'

const serverEnvSchema = z.object({
    NODE_ENV: z.enum(['development', 'test', 'staging', 'production']).default('development'),
    DATABASE_URL: z.string().url().default('postgresql://platform:platform@localhost:5432/platform?schema=public'),
    REDIS_URL: z.string().url().default('redis://localhost:6379'),
    API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    WEB_ORIGIN: z.string().url().default('http://localhost:3000'),
    PASSWORD_RESET_URL: z.string().url().default('http://localhost:3000/reset-password'),
    SMTP_HOST: z.string().trim().min(1).optional(),
    SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
    SMTP_SECURE: z
        .enum(['true', 'false'])
        .transform((value) => value === 'true')
        .default('false'),
    SMTP_USER: z.string().trim().min(1).optional(),
    SMTP_PASSWORD: z.string().min(1).optional(),
    EMAIL_FROM: z.string().email().optional(),
    TWILIO_ACCOUNT_SID: z.string().min(1).optional(),
    TWILIO_AUTH_TOKEN: z.string().min(1).optional(),
    TWILIO_WHATSAPP_FROM: z.string().min(1).default('whatsapp:+14155238886'),
    TWILIO_STATUS_CALLBACK_URL: z.string().url().optional(),
    // Base64-encoded 32-byte key encrypting ChannelAccount.credentials at rest.
    // Generate with: node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
    CREDENTIALS_ENCRYPTION_KEY: z.string().min(1).optional(),
    // Meta app-level settings only. Per-tenant access tokens live on ChannelAccount.credentials.
    META_APP_SECRET: z.string().min(1).optional(),
    META_WEBHOOK_VERIFY_TOKEN: z.string().min(1).optional(),
    META_API_VERSION: z
        .string()
        .trim()
        .regex(/^v\d+\.\d+$/)
        .default('v21.0'),
    META_GRAPH_BASE_URL: z.string().url().default('https://graph.facebook.com'),
    NVIDIA_NIM_BASE_URL: z.string().url().default('https://integrate.api.nvidia.com/v1'),
    NVIDIA_NIM_API_KEY: z.string().min(1).optional(),
    NVIDIA_NIM_MODEL: z.string().min(1).default('meta/llama-3.1-8b-instruct'),
    HELPDESK_PILOT_MODE: z
        .enum(['true', 'false'])
        .transform((value) => value === 'true')
        .default('false'),
    RECEPTIONIST_PILOT_MODE: z
        .enum(['true', 'false'])
        .transform((value) => value === 'true')
        .default('false'),
    CRM_PILOT_MODE: z
        .enum(['true', 'false'])
        .transform((value) => value === 'true')
        .default('false'),
    RESTAURANT_PILOT_MODE: z
        .enum(['true', 'false'])
        .transform((value) => value === 'true')
        .default('false'),
    PAYSTACK_SECRET_KEY: z.string().min(1).optional(),
    PAYSTACK_BASE_URL: z.string().url().default('https://api.paystack.co'),
    // Direct user provisioning is disabled entirely when this is unset. There is no
    // self-serve signup, so leaving it unset in production is the intended posture.
    PLATFORM_BOOTSTRAP_TOKEN: z.string().min(24).optional(),
    // Error reporting is disabled entirely when SENTRY_DSN is unset.
    SENTRY_DSN: z.string().url().optional(),
    RELEASE_VERSION: z.string().trim().min(1).optional(),
})

export type ServerEnv = z.infer<typeof serverEnvSchema>

export function loadServerEnv(source: NodeJS.ProcessEnv = process.env): ServerEnv {
    // A blank value means "not set". .env files and hosting dashboards both produce
    // empty strings for unfilled optional variables, and without this every optional
    // field would fail validation and take the process down at boot.
    const provided = Object.fromEntries(
        Object.entries(source).filter(([, value]) => value !== undefined && value !== '')
    )
    return serverEnvSchema.parse(provided)
}

export { captureError, flushObservability, initObservability, isObservabilityEnabled } from './observability'
