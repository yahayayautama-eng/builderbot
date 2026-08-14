'use client'

import { useEffect, useState } from 'react'

import { apiFetch, currentOrganizationId } from '../lib/api'

type Overview = {
    windowHours: number
    messages: { inbound: number; outbound: number; total: number; failed: number }
    automationRate: number | null
    openHandoffs: number
    activeChannels: number
    totalChannels: number
    channels: { id: string; provider: string; label: string; isActive: boolean; messages: number }[]
    needsHuman: { id: string; contact: string; assignedTo: string | null; lastMessageAt: string | null }[]
}

const WINDOWS = [
    { label: '24h', hours: 24 },
    { label: '7d', hours: 168 },
    { label: '30d', hours: 720 },
]

function relativeTime(value: string | null): string {
    if (!value) return '—'
    const minutes = Math.round((Date.now() - new Date(value).getTime()) / 60_000)
    if (minutes < 1) return 'just now'
    if (minutes < 60) return `${minutes}m`
    if (minutes < 1440) return `${Math.round(minutes / 60)}h`
    return `${Math.round(minutes / 1440)}d`
}

export function OverviewPanel() {
    const [overview, setOverview] = useState<Overview | null>(null)
    const [hours, setHours] = useState(24)
    const [error, setError] = useState('')
    const [loading, setLoading] = useState(true)

    useEffect(() => {
        const organizationId = currentOrganizationId()
        if (!organizationId) {
            setLoading(false)
            setError('Select an organization to see live metrics.')
            return
        }
        setLoading(true)
        apiFetch<Overview>(`/api/v1/organizations/${organizationId}/overview?hours=${hours}`, {
            headers: { 'x-organization-id': organizationId },
        })
            .then((result) => {
                setOverview(result)
                setError('')
            })
            .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : 'Could not load metrics'))
            .finally(() => setLoading(false))
    }, [hours])

    const windowLabel = WINDOWS.find((item) => item.hours === hours)?.label ?? `${hours}h`
    const kpis: [string, string, string][] = overview
        ? [
              [
                  'Messages handled',
                  overview.messages.total.toLocaleString(),
                  `${overview.messages.inbound.toLocaleString()} in · ${overview.messages.outbound.toLocaleString()} out`,
              ],
              [
                  'Automation rate',
                  overview.automationRate === null ? '—' : `${Math.round(overview.automationRate * 100)}%`,
                  overview.automationRate === null ? 'No replies sent yet' : 'Replies without handoff',
              ],
              ['Failed messages', overview.messages.failed.toLocaleString(), `In the last ${windowLabel}`],
              [
                  'Open handoffs',
                  overview.openHandoffs.toLocaleString(),
                  overview.openHandoffs === 0 ? 'Nothing waiting' : 'Waiting for a human',
              ],
              [
                  'Active channels',
                  `${overview.activeChannels} / ${overview.totalChannels}`,
                  overview.totalChannels === 0 ? 'No channel connected' : 'Connected accounts',
              ],
          ]
        : []

    return (
        <>
            <div className="overview-meta">
                <span>
                    Live operations · last {windowLabel}
                    {loading ? ' · loading…' : ''}
                </span>
                <div>
                    {WINDOWS.map((item) => (
                        <button
                            key={item.hours}
                            className={item.hours === hours ? 'selected' : ''}
                            onClick={() => setHours(item.hours)}
                            type="button"
                        >
                            {item.label}
                        </button>
                    ))}
                </div>
            </div>

            {error ? <p className="panel-error">{error}</p> : null}

            <section className="kpi-grid" aria-label="Key performance indicators">
                {kpis.map(([label, value, note]) => (
                    <article key={label}>
                        <span>{label}</span>
                        <strong>{value}</strong>
                        <small>{note}</small>
                    </article>
                ))}
            </section>

            <section className="operations-grid">
                <div className="operations-left">
                    <article className="panel channel-health">
                        <h3>Channels</h3>
                        <div className="channel-row channel-head">
                            <span>channel</span>
                            <span>provider</span>
                            <span>msgs</span>
                            <span>state</span>
                        </div>
                        {overview?.channels.length ? (
                            overview.channels.map((channel) => (
                                <div className="channel-row" key={channel.id}>
                                    <span>{channel.label}</span>
                                    <span>{channel.provider}</span>
                                    <span>{channel.messages.toLocaleString()}</span>
                                    <span className={channel.isActive ? 'healthy' : 'degraded'}>
                                        {channel.isActive ? 'Active' : 'Inactive'}
                                    </span>
                                </div>
                            ))
                        ) : (
                            <p className="panel-empty">No channel accounts connected yet.</p>
                        )}
                    </article>
                </div>
                <div className="operations-right">
                    <article className="panel human-panel">
                        <header>
                            <b>Needs a human</b>
                            <span>{overview?.openHandoffs ?? 0} open</span>
                        </header>
                        {overview?.needsHuman.length ? (
                            overview.needsHuman.map((item) => (
                                <a href="/inbox" key={item.id}>
                                    <b>{item.contact}</b> · {item.assignedTo ?? 'Unassigned'}
                                    <small>{relativeTime(item.lastMessageAt)}</small>
                                </a>
                            ))
                        ) : (
                            <p className="panel-empty">Nothing is waiting on a human.</p>
                        )}
                    </article>
                </div>
            </section>
        </>
    )
}
