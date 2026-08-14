import * as Sentry from '@sentry/node'

import type { ServerEnv } from './index'

let enabled = false

/**
 * Initializes error reporting. A no-op when SENTRY_DSN is unset, so local and
 * test runs need no configuration and never emit events.
 *
 * Lives alongside config rather than in its own package because both apps
 * already depend on this package for the environment it reads.
 */
export function initObservability(service: 'api' | 'worker', env: ServerEnv): boolean {
    if (enabled) return false
    if (!env.SENTRY_DSN) {
        // Silence is the correct default locally, but in production it means every
        // captureError call is discarded, including exhausted worker job retries.
        // Say so at boot rather than letting failures disappear unnoticed.
        if (env.NODE_ENV === 'production')
            console.warn(
                `[${service}] SENTRY_DSN is not set: error reporting is disabled and failures will not be recorded anywhere.`
            )
        return false
    }
    Sentry.init({
        dsn: env.SENTRY_DSN,
        environment: env.NODE_ENV,
        release: env.RELEASE_VERSION,
        // Tenant messages and channel credentials must never leave the platform in
        // an error report; send no request bodies, headers, or user identifiers.
        sendDefaultPii: false,
        tracesSampleRate: 0,
    })
    Sentry.setTag('service', service)
    enabled = true
    return true
}

export function isObservabilityEnabled(): boolean {
    return enabled
}

/** Reports an error, with optional non-sensitive context. Safe to call when disabled. */
export function captureError(error: unknown, context?: Record<string, string>): void {
    if (!enabled) return
    Sentry.captureException(error, context ? { tags: context } : undefined)
}

/** Drains pending events before the process exits. */
export async function flushObservability(timeoutMs = 2000): Promise<void> {
    if (!enabled) return
    await Sentry.flush(timeoutMs).catch(() => undefined)
}
