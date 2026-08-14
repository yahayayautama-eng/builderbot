import type { Metadata } from 'next'
import { IBM_Plex_Mono, Manrope } from 'next/font/google'
import type { ReactNode } from 'react'

import './globals.css'

const manrope = Manrope({
    subsets: ['latin'],
    weight: ['400', '500', '600', '700', '800'],
    variable: '--font-manrope',
})
const ibmPlexMono = IBM_Plex_Mono({
    subsets: ['latin'],
    weight: ['500', '600'],
    variable: '--font-ibm-plex-mono',
})

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3100'

export const metadata: Metadata = {
    metadataBase: new URL(siteUrl),
    title: 'Nuvrenta — WhatsApp AI for helpdesk, CRM, bookings, and orders',
    description:
        'Nuvrenta connects WhatsApp to an AI helpdesk, CRM, receptionist, and restaurant ordering system, all in one multi-tenant platform.',
    alternates: { canonical: '/' },
    openGraph: {
        type: 'website',
        url: siteUrl,
        siteName: 'Nuvrenta',
        title: 'Nuvrenta — WhatsApp AI for helpdesk, CRM, bookings, and orders',
        description:
            'Nuvrenta connects WhatsApp to an AI helpdesk, CRM, receptionist, and restaurant ordering system, all in one multi-tenant platform.',
    },
    twitter: {
        card: 'summary',
        title: 'Nuvrenta — WhatsApp AI for helpdesk, CRM, bookings, and orders',
        description:
            'Nuvrenta connects WhatsApp to an AI helpdesk, CRM, receptionist, and restaurant ordering system, all in one multi-tenant platform.',
    },
}

const organizationJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: 'Nuvrenta',
    url: siteUrl,
}

export default function RootLayout({ children }: { children: ReactNode }) {
    return (
        <html lang="en" className={`${manrope.variable} ${ibmPlexMono.variable}`}>
            <body>
                <script
                    type="application/ld+json"
                    dangerouslySetInnerHTML={{ __html: JSON.stringify(organizationJsonLd) }}
                />
                {children}
            </body>
        </html>
    )
}
