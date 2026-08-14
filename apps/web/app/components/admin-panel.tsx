'use client'

import { useEffect, useState } from 'react'

import { apiFetch } from '../lib/api'

type AdminOrganization = {
    id: string
    name: string
    slug: string
    _count: { memberships: number; conversations: number; helpdeskTickets: number }
}
type Observability = {
    database: string
    organizations: number
    activeConversations: number
    openTickets: number
    failedMessages: number
    failedWebhooks: number
    queues: { inbound: Record<string, number> }
    providers: { twilio: boolean; nvidiaNim: boolean }
}

export function AdminPanel() {
    const [organizations, setOrganizations] = useState<AdminOrganization[]>([])
    const [observability, setObservability] = useState<Observability | null>(null)
    const [message, setMessage] = useState('')

    useEffect(() => {
        Promise.all([
            apiFetch<AdminOrganization[]>('/api/v1/admin/organizations'),
            apiFetch<Observability>('/api/v1/admin/observability'),
        ])
            .then(([items, health]) => {
                setOrganizations(items)
                setObservability(health)
            })
            .catch((cause) => setMessage(cause instanceof Error ? cause.message : 'Unable to load operations'))
    }, [])

    return (
        <>
            {message && (
                <p className="auth-error" role="alert">
                    {message}
                </p>
            )}
            {observability && (
                <section className="helpdesk-metrics" aria-label="Platform operations">
                    <article>
                        <span>Database</span>
                        <strong>{observability.database}</strong>
                    </article>
                    <article>
                        <span>Organizations</span>
                        <strong>{observability.organizations}</strong>
                    </article>
                    <article>
                        <span>Open tickets</span>
                        <strong>{observability.openTickets}</strong>
                    </article>
                    <article>
                        <span>Failed webhooks</span>
                        <strong>{observability.failedWebhooks}</strong>
                    </article>
                    <article>
                        <span>Failed messages</span>
                        <strong>{observability.failedMessages}</strong>
                    </article>
                    <article>
                        <span>Twilio</span>
                        <strong>{observability.providers.twilio ? 'ready' : 'missing'}</strong>
                    </article>
                </section>
            )}
            <section className="members-card" aria-label="Organizations">
                <h2>Organizations</h2>
                {organizations.map((organization) => (
                    <article key={organization.id}>
                        <div>
                            <strong>{organization.name}</strong>
                            <small>
                                {organization.slug} · {organization._count.memberships} members ·{' '}
                                {organization._count.helpdeskTickets} tickets
                            </small>
                        </div>
                        <span className="member-status active">ACTIVE</span>
                    </article>
                ))}
                {!organizations.length && !message && <p className="auth-muted">No organizations found.</p>}
            </section>
        </>
    )
}
