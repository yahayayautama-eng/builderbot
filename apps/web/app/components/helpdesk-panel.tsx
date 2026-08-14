'use client'

import { useEffect, useState, type FormEvent } from 'react'

import { API_BASE_URL, apiFetch, currentOrganizationId, setCurrentOrganizationId } from '../lib/api'

type Organization = { organization: { id: string; name: string }; status: string }
type Category = { id: string; name: string }
type Department = { id: string; code: string; name: string; categories: Category[] }
type Member = { user: { id: string; name: string | null; email: string }; status: string }
type Ticket = {
    id: string
    ticketNumber: string
    title: string
    description: string
    status: string
    priority: string
    resolutionDueAt: string | null
    department: { name: string }
    category: { name: string }
    assignedAgent: { id: string; name: string | null; email: string } | null
}
type TicketDetail = Ticket & {
    comments: { id: string; body: string; isInternal: boolean; author: { name: string | null; email: string } | null }[]
}
type Metrics = { total: number; overdue: number; byStatus: Record<string, number>; byPriority: Record<string, number> }

export function HelpdeskPanel() {
    const [organizationId, setOrganizationId] = useState('')
    const [organizations, setOrganizations] = useState<Organization[]>([])
    const [departments, setDepartments] = useState<Department[]>([])
    const [members, setMembers] = useState<Member[]>([])
    const [tickets, setTickets] = useState<Ticket[]>([])
    const [metrics, setMetrics] = useState<Metrics>({ total: 0, overdue: 0, byStatus: {}, byPriority: {} })
    const [selected, setSelected] = useState<TicketDetail | null>(null)
    const [departmentId, setDepartmentId] = useState('')
    const [categoryId, setCategoryId] = useState('')
    const [title, setTitle] = useState('')
    const [description, setDescription] = useState('')
    const [priority, setPriority] = useState('NORMAL')
    const [comment, setComment] = useState('')
    const [internalComment, setInternalComment] = useState(false)
    const [error, setError] = useState('')

    const categories = departments.find((department) => department.id === departmentId)?.categories ?? []

    async function load(id: string) {
        const [catalog, items, summary, organizationMembers] = await Promise.all([
            apiFetch<Department[]>(`/api/v1/organizations/${id}/helpdesk/departments`, {
                headers: { 'x-organization-id': id },
            }),
            apiFetch<Ticket[]>(`/api/v1/organizations/${id}/helpdesk/tickets`, {
                headers: { 'x-organization-id': id },
            }),
            apiFetch<Metrics>(`/api/v1/organizations/${id}/helpdesk/metrics`, { headers: { 'x-organization-id': id } }),
            apiFetch<Member[]>(`/api/v1/organizations/${id}/memberships`, { headers: { 'x-organization-id': id } }),
        ])
        setDepartments(catalog)
        setTickets(items)
        setMetrics(summary)
        setMembers(organizationMembers.filter((member) => member.status === 'ACTIVE'))
        const department = catalog.find((item) => item.code === 'ICT') ?? catalog[0]
        setDepartmentId(department?.id ?? '')
        setCategoryId(department?.categories[0]?.id ?? '')
        if (items[0])
            setSelected(
                await apiFetch<TicketDetail>(`/api/v1/organizations/${id}/helpdesk/tickets/${items[0].id}`, {
                    headers: { 'x-organization-id': id },
                })
            )
        else setSelected(null)
    }

    async function createTicket(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        setError('')
        try {
            await apiFetch(`/api/v1/organizations/${organizationId}/helpdesk/tickets`, {
                method: 'POST',
                headers: { 'x-organization-id': organizationId },
                body: JSON.stringify({ departmentId, categoryId, title, description, priority }),
            })
            setTitle('')
            setDescription('')
            await load(organizationId)
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : 'Unable to create ticket')
        }
    }

    async function updateStatus(status: string) {
        if (!selected) return
        try {
            await apiFetch(`/api/v1/organizations/${organizationId}/helpdesk/tickets/${selected.id}`, {
                method: 'PATCH',
                headers: { 'x-organization-id': organizationId },
                body: JSON.stringify({ status }),
            })
            await load(organizationId)
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : 'Unable to update ticket')
        }
    }

    async function updateAssignee(assignedAgentId: string) {
        if (!selected) return
        try {
            await apiFetch(`/api/v1/organizations/${organizationId}/helpdesk/tickets/${selected.id}`, {
                method: 'PATCH',
                headers: { 'x-organization-id': organizationId },
                body: JSON.stringify({ assignedAgentId: assignedAgentId || null }),
            })
            await load(organizationId)
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : 'Unable to assign ticket')
        }
    }

    function formatDue(value: string | null): string {
        if (!value) return 'No SLA'
        const minutes = Math.round((new Date(value).getTime() - Date.now()) / 60_000)
        return minutes <= 0 ? 'SLA overdue' : `SLA due in ${minutes}m`
    }

    async function addComment(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        if (!selected || !comment.trim()) return
        try {
            await apiFetch(`/api/v1/organizations/${organizationId}/helpdesk/tickets/${selected.id}/comments`, {
                method: 'POST',
                headers: { 'x-organization-id': organizationId },
                body: JSON.stringify({ body: comment, isInternal: internalComment }),
            })
            setComment('')
            setInternalComment(false)
            setSelected(
                await apiFetch<TicketDetail>(
                    `/api/v1/organizations/${organizationId}/helpdesk/tickets/${selected.id}`,
                    { headers: { 'x-organization-id': organizationId } }
                )
            )
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : 'Unable to add comment')
        }
    }

    async function exportReport() {
        try {
            const response = await fetch(
                `${API_BASE_URL}/api/v1/organizations/${organizationId}/helpdesk/reports/tickets.csv`,
                { credentials: 'include', headers: { 'x-organization-id': organizationId } }
            )
            if (!response.ok) throw new Error('Unable to export Helpdesk report')
            const url = URL.createObjectURL(await response.blob())
            const link = document.createElement('a')
            link.href = url
            link.download = 'helpdesk-tickets.csv'
            link.click()
            URL.revokeObjectURL(url)
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : 'Unable to export Helpdesk report')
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
            .catch((cause) => setError(cause instanceof Error ? cause.message : 'Unable to load Helpdesk'))
    }, [])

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
            <section className="helpdesk-metrics" aria-label="Helpdesk metrics">
                <article>
                    <span>Total tickets</span>
                    <strong>{metrics.total}</strong>
                </article>
                <article>
                    <span>Overdue</span>
                    <strong className={metrics.overdue ? 'metric-alert' : ''}>{metrics.overdue}</strong>
                </article>
                <article>
                    <span>In progress</span>
                    <strong>{metrics.byStatus.IN_PROGRESS ?? 0}</strong>
                </article>
                <article>
                    <span>Critical</span>
                    <strong>{metrics.byPriority.CRITICAL ?? 0}</strong>
                </article>
                <button type="button" onClick={() => void exportReport()} disabled={!organizationId}>
                    Export CSV
                </button>
            </section>
            <section className="helpdesk-create">
                <h2>New ticket</h2>
                <form className="helpdesk-form" onSubmit={(event) => void createTicket(event)}>
                    <label>
                        Department
                        <select
                            value={departmentId}
                            onChange={(event) => {
                                setDepartmentId(event.target.value)
                                setCategoryId(
                                    departments.find((item) => item.id === event.target.value)?.categories[0]?.id ?? ''
                                )
                            }}
                        >
                            {departments.map((item) => (
                                <option key={item.id} value={item.id}>
                                    {item.name}
                                </option>
                            ))}
                        </select>
                    </label>
                    <label>
                        Category
                        <select value={categoryId} onChange={(event) => setCategoryId(event.target.value)}>
                            {categories.map((item) => (
                                <option key={item.id} value={item.id}>
                                    {item.name}
                                </option>
                            ))}
                        </select>
                    </label>
                    <label>
                        Priority
                        <select value={priority} onChange={(event) => setPriority(event.target.value)}>
                            {['LOW', 'NORMAL', 'HIGH', 'URGENT', 'CRITICAL'].map((item) => (
                                <option key={item}>{item}</option>
                            ))}
                        </select>
                    </label>
                    <label>
                        Title
                        <input
                            value={title}
                            onChange={(event) => setTitle(event.target.value)}
                            required
                            maxLength={200}
                        />
                    </label>
                    <label className="helpdesk-wide">
                        Description
                        <textarea
                            value={description}
                            onChange={(event) => setDescription(event.target.value)}
                            required
                            rows={3}
                        />
                    </label>
                    <button type="submit" disabled={!organizationId || !departmentId || !categoryId}>
                        Create ticket
                    </button>
                </form>
            </section>
            <section className="inbox-layout helpdesk-layout" aria-label="Helpdesk tickets">
                <div className="inbox-list">
                    <header>
                        <strong>Tickets</strong>
                        <span>{tickets.length}</span>
                    </header>
                    {tickets.map((ticket) => (
                        <button
                            className={`inbox-row ${selected?.id === ticket.id ? 'selected' : ''}`}
                            key={ticket.id}
                            onClick={() =>
                                void apiFetch<TicketDetail>(
                                    `/api/v1/organizations/${organizationId}/helpdesk/tickets/${ticket.id}`,
                                    { headers: { 'x-organization-id': organizationId } }
                                ).then(setSelected)
                            }
                        >
                            <b>
                                {ticket.ticketNumber} · {ticket.title}
                            </b>
                            <small>
                                {ticket.status} · {ticket.priority} · {ticket.category.name}
                            </small>
                        </button>
                    ))}
                    {!tickets.length && <p className="auth-muted">No tickets yet.</p>}
                </div>
                <article className="inbox-thread">
                    {selected ? (
                        <>
                            <header>
                                <div>
                                    <strong>
                                        {selected.ticketNumber} · {selected.title}
                                    </strong>
                                    <small>
                                        {selected.department.name} / {selected.category.name} ·{' '}
                                        {formatDue(selected.resolutionDueAt)}
                                    </small>
                                </div>
                                <div className="helpdesk-ticket-controls">
                                    <label className="sr-only" htmlFor="helpdesk-assignee">
                                        Assign agent
                                    </label>
                                    <select
                                        id="helpdesk-assignee"
                                        value={selected.assignedAgent?.id ?? ''}
                                        onChange={(event) => void updateAssignee(event.target.value)}
                                    >
                                        <option value="">Unassigned</option>
                                        {members.map((member) => (
                                            <option value={member.user.id} key={member.user.id}>
                                                {member.user.name || member.user.email}
                                            </option>
                                        ))}
                                    </select>
                                    <select
                                        value={selected.status}
                                        onChange={(event) => void updateStatus(event.target.value)}
                                    >
                                        {[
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
                                        ].map((item) => (
                                            <option key={item}>{item}</option>
                                        ))}
                                    </select>
                                </div>
                            </header>
                            <div className="thread-messages">
                                <p>{selected.description}</p>
                                {selected.comments.map((item) => (
                                    <p key={item.id} className={item.isInternal ? 'outbound' : ''}>
                                        {item.body}
                                        <small> · {item.author?.name || item.author?.email || 'System'}</small>
                                    </p>
                                ))}
                            </div>
                            <form className="inbox-reply" onSubmit={(event) => void addComment(event)}>
                                <label htmlFor="helpdesk-comment">Reply or note</label>
                                <textarea
                                    id="helpdesk-comment"
                                    rows={3}
                                    value={comment}
                                    onChange={(event) => setComment(event.target.value)}
                                    placeholder="Reply to requester or add an internal note"
                                />
                                <label className="helpdesk-checkbox">
                                    <input
                                        type="checkbox"
                                        checked={internalComment}
                                        onChange={(event) => setInternalComment(event.target.checked)}
                                    />{' '}
                                    Internal note only
                                </label>
                                <button type="submit" disabled={!comment.trim()}>
                                    Send update
                                </button>
                            </form>
                        </>
                    ) : (
                        <div className="inbox-empty">Select a ticket</div>
                    )}
                </article>
            </section>
        </>
    )
}
