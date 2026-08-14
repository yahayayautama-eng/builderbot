'use client'

import { useEffect, useState } from 'react'

import { apiFetch, currentOrganizationId, setCurrentOrganizationId } from '../lib/api'

type Organization = { organization: { id: string; name: string }; status: string }
type Pipeline = { id: string; name: string; stages: { id: string; name: string; position: number }[] }
type Lead = {
    id: string
    status: string
    qualificationScore: number | null
    contact: { name: string | null; externalId: string }
    deals: { id: string; title: string; status: string; stage: { id: string; name: string } }[]
    summaries: { summary: string; intent: string | null; qualificationScore: number | null }[]
}
type Report = {
    leads: { status: string; _count: { _all: number } }[]
    deals: { status: string; _count: { _all: number }; _sum: { valueKobo: number | null } }[]
}

export function CrmPanel() {
    const [organizationId, setOrganizationId] = useState('')
    const [organizations, setOrganizations] = useState<Organization[]>([])
    const [pipelines, setPipelines] = useState<Pipeline[]>([])
    const [leads, setLeads] = useState<Lead[]>([])
    const [report, setReport] = useState<Report | null>(null)
    const [error, setError] = useState('')

    async function load(id: string) {
        const headers = { 'x-organization-id': id }
        const [pipelineItems, leadItems, reportItem] = await Promise.all([
            apiFetch<Pipeline[]>(`/api/v1/organizations/${id}/crm/pipelines`, { headers }),
            apiFetch<Lead[]>(`/api/v1/organizations/${id}/crm/leads`, { headers }),
            apiFetch<Report>(`/api/v1/organizations/${id}/crm/reports`, { headers }),
        ])
        setPipelines(pipelineItems)
        setLeads(leadItems)
        setReport(reportItem)
    }

    async function moveDeal(dealId: string, stageId: string) {
        try {
            await apiFetch(`/api/v1/organizations/${organizationId}/crm/deals/${dealId}`, {
                method: 'PATCH',
                headers: { 'x-organization-id': organizationId },
                body: JSON.stringify({ stageId }),
            })
            await load(organizationId)
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : 'Unable to move deal')
        }
    }

    useEffect(() => {
        apiFetch<Organization[]>('/api/v1/users/me/organizations')
            .then((items) => {
                const active = items.filter((item) => item.status === 'ACTIVE')
                setOrganizations(active)
                const id =
                    active.find((item) => item.organization.id === currentOrganizationId())?.organization.id ??
                    active[0]?.organization.id ??
                    ''
                if (id) {
                    setOrganizationId(id)
                    setCurrentOrganizationId(id)
                    void load(id)
                }
            })
            .catch((cause) => setError(cause instanceof Error ? cause.message : 'Unable to load CRM'))
    }, [])

    const pipeline = pipelines[0]
    return (
        <>
            {organizations.length > 1 && (
                <label className="settings-org">
                    Organization
                    <select
                        value={organizationId}
                        onChange={(event) => {
                            const id = event.target.value
                            setOrganizationId(id)
                            setCurrentOrganizationId(id)
                            void load(id)
                        }}
                    >
                        {organizations.map((item) => (
                            <option key={item.organization.id} value={item.organization.id}>
                                {item.organization.name}
                            </option>
                        ))}
                    </select>
                </label>
            )}
            {error && (
                <p className="auth-error" role="alert">
                    {error}
                </p>
            )}
            <section className="crm-summary">
                <article>
                    <span>Leads</span>
                    <b>{report?.leads.reduce((total, item) => total + item._count._all, 0) ?? 0}</b>
                </article>
                <article>
                    <span>Open deals</span>
                    <b>{report?.deals.find((item) => item.status === 'OPEN')?._count._all ?? 0}</b>
                </article>
                <article>
                    <span>Pipeline value</span>
                    <b>
                        ₦
                        {(
                            (report?.deals.find((item) => item.status === 'OPEN')?._sum.valueKobo ?? 0) / 100
                        ).toLocaleString()}
                    </b>
                </article>
            </section>
            <section className="crm-board">
                <article className="helpdesk-create">
                    <h2>{pipeline?.name ?? 'Sales'} pipeline</h2>
                    {!pipeline && (
                        <p className="auth-muted">Run the database seed to create the default sales pipeline.</p>
                    )}
                    {pipeline?.stages.map((stage) => (
                        <div className="crm-column" key={stage.id}>
                            <h3>{stage.name}</h3>
                            {leads.flatMap((lead) =>
                                lead.deals
                                    .filter((deal) => deal.stage.id === stage.id)
                                    .map((deal) => (
                                        <div className="crm-card" key={deal.id}>
                                            <b>{deal.title}</b>
                                            <span>{lead.contact.name || lead.contact.externalId}</span>
                                            <select
                                                value={deal.stage.id}
                                                onChange={(event) => void moveDeal(deal.id, event.target.value)}
                                                aria-label={`Move ${deal.title}`}
                                            >
                                                {pipeline.stages.map((option) => (
                                                    <option key={option.id} value={option.id}>
                                                        {option.name}
                                                    </option>
                                                ))}
                                            </select>
                                        </div>
                                    ))
                            )}
                        </div>
                    ))}
                </article>
                <article className="helpdesk-create">
                    <h2>Leads</h2>
                    {leads.map((lead) => (
                        <div className="crm-lead" key={lead.id}>
                            <b>{lead.contact.name || lead.contact.externalId}</b>
                            <span>
                                {lead.status} · score {lead.qualificationScore ?? '—'}
                            </span>
                            {lead.summaries[0] && <small>{lead.summaries[0].summary}</small>}
                        </div>
                    ))}
                    {!leads.length && (
                        <p className="auth-muted">WhatsApp leads will appear here when CRM pilot mode is enabled.</p>
                    )}
                </article>
            </section>
        </>
    )
}
