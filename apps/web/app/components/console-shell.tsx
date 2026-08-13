'use client'

import { usePathname } from 'next/navigation'
import type { ReactNode } from 'react'

import {
    AppointmentsIcon,
    BillingIcon,
    CrmIcon,
    HelpdeskIcon,
    InboxIcon,
    OperationsIcon,
    OverviewIcon,
    RestaurantIcon,
    SettingsIcon,
    TemplatesIcon,
} from './icons'
import { OrganizationSwitcher } from './organization-switcher'

const NAV_ITEMS = [
    { href: '/', label: 'Overview', Icon: OverviewIcon },
    { href: '/inbox', label: 'Inbox', Icon: InboxIcon },
    { href: '/helpdesk', label: 'Helpdesk', Icon: HelpdeskIcon },
    { href: '/receptionist', label: 'Appointments', Icon: AppointmentsIcon },
    { href: '/restaurant', label: 'Restaurant', Icon: RestaurantIcon },
    { href: '/crm', label: 'CRM', Icon: CrmIcon },
    { href: '/templates', label: 'Templates', Icon: TemplatesIcon },
    { href: '/billing', label: 'Billing', Icon: BillingIcon },
    { href: '/settings/members', label: 'Settings', Icon: SettingsIcon },
    { href: '/admin', label: 'Operations', Icon: OperationsIcon },
] as const

export function ConsoleShell({
    eyebrow,
    title,
    description,
    children,
}: {
    eyebrow?: string
    title: string
    description?: string
    children: ReactNode
}) {
    const pathname = usePathname()

    return (
        <div className="console-shell">
            <aside className="console-rail" aria-label="Main navigation">
                <a className="console-brand" href="/">
                    <b>N</b>
                    <span>Nuvrenta</span>
                </a>
                <nav className="console-nav">
                    {NAV_ITEMS.map(({ href, label, Icon }) => {
                        const active = href === '/' ? pathname === '/' : pathname.startsWith(href)
                        return (
                            <a
                                key={href}
                                href={href}
                                className={active ? 'active' : undefined}
                                aria-current={active ? 'page' : undefined}
                            >
                                <Icon />
                                <span>{label}</span>
                            </a>
                        )
                    })}
                </nav>
            </aside>

            <div className="console-content">
                <header className="console-toolbar">
                    <OrganizationSwitcher />
                    <div className="console-toolbar-title">
                        {eyebrow ? <p className="eyebrow">{eyebrow}</p> : null}
                        <h1>{title}</h1>
                        {description ? <p className="auth-muted">{description}</p> : null}
                    </div>
                </header>

                <main className="console-main">{children}</main>

                <footer className="legal-links">
                    <a href="/terms">Terms</a>
                    <a href="/privacy">Privacy</a>
                </footer>
            </div>
        </div>
    )
}
