import type { NextConfig } from 'next'
import path from 'node:path'

const contentSecurityPolicy = [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self' data:",
    "connect-src 'self'",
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
                ],
            },
        ]
    },
}

export default nextConfig
