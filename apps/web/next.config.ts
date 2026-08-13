import type { NextConfig } from 'next'
import path from 'node:path'

const apiOrigin = (() => {
    try {
        return new URL(process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://localhost:4000').origin
    } catch {
        return 'http://localhost:4000'
    }
})()

// ponytail: 'unsafe-inline' in script-src is required because Next's App Router
// injects inline bootstrap scripts. Tightening it means emitting a per-request
// nonce from middleware and threading it through; do that if the console ever
// serves untrusted content.
const contentSecurityPolicy = [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    `connect-src 'self' ${apiOrigin}`,
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
].join('; ')

const nextConfig: NextConfig = {
    outputFileTracingRoot: path.resolve(__dirname, '../..'),
    async headers() {
        return [
            {
                source: '/:path*',
                headers: [
                    { key: 'content-security-policy', value: contentSecurityPolicy },
                    { key: 'x-content-type-options', value: 'nosniff' },
                    { key: 'x-frame-options', value: 'DENY' },
                    { key: 'referrer-policy', value: 'strict-origin-when-cross-origin' },
                    { key: 'permissions-policy', value: 'camera=(), microphone=(), geolocation=()' },
                    // The authenticated console must never appear in search results.
                    { key: 'x-robots-tag', value: 'noindex, nofollow' },
                ],
            },
        ]
    },
}

export default nextConfig
