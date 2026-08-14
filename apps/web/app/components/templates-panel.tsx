'use client'

import { useEffect, useState, type FormEvent } from 'react'

import { apiFetch, currentOrganizationId, setCurrentOrganizationId } from '../lib/api'

type Organization = { organization: { id: string; name: string }; status: string }
type Template = {
    id: string
    contentSid: string
    friendlyName: string
    language: string
    category: string
    status: string
    rejectionReason: string | null
    bodyVariables: string[]
}

export function TemplatesPanel() {
    const [organizationId, setOrganizationId] = useState('')
    const [organizations, setOrganizations] = useState<Organization[]>([])
    const [templates, setTemplates] = useState<Template[]>([])
    const [contentSid, setContentSid] = useState('')
    const [friendlyName, setFriendlyName] = useState('')
    const [language, setLanguage] = useState('en')
    const [category, setCategory] = useState('UTILITY')
    const [variables, setVariables] = useState('')
    const [message, setMessage] = useState('')

    async function load(id: string) {
        setTemplates(
            await apiFetch<Template[]>(`/api/v1/organizations/${id}/message-templates`, {
                headers: { 'x-organization-id': id },
            })
        )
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
            .catch((cause) => setMessage(cause instanceof Error ? cause.message : 'Unable to load templates'))
    }, [])

    async function createTemplate(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        try {
            await apiFetch(`/api/v1/organizations/${organizationId}/message-templates`, {
                method: 'POST',
                headers: { 'x-organization-id': organizationId },
                body: JSON.stringify({
                    contentSid,
                    friendlyName,
                    language,
                    category,
                    bodyVariables: variables
                        .split(',')
                        .map((item) => item.trim())
                        .filter(Boolean),
                }),
            })
            setContentSid('')
            setFriendlyName('')
            setVariables('')
            setMessage('Template saved. Sync it after submitting it in Twilio.')
            await load(organizationId)
        } catch (cause) {
            setMessage(cause instanceof Error ? cause.message : 'Unable to save template')
        }
    }

    async function syncTemplate(id: string) {
        try {
            await apiFetch(`/api/v1/organizations/${organizationId}/message-templates/${id}/sync`, {
                method: 'POST',
                headers: { 'x-organization-id': organizationId },
            })
            setMessage('Template status synced from Twilio.')
            await load(organizationId)
        } catch (cause) {
            setMessage(cause instanceof Error ? cause.message : 'Unable to sync template')
        }
    }

    async function submitTemplate(id: string) {
        try {
            await apiFetch(`/api/v1/organizations/${organizationId}/message-templates/${id}/submit`, {
                method: 'POST',
                headers: { 'x-organization-id': organizationId },
            })
            setMessage('Template submitted to Twilio for WhatsApp approval.')
            await load(organizationId)
        } catch (cause) {
            setMessage(cause instanceof Error ? cause.message : 'Unable to submit template')
        }
    }

    return (
        <>
            {organizations.length > 1 && (
                <label className="settings-org">
                    Organization
                    <select
                        value={organizationId}
                        onChange={(event) => {
                            setOrganizationId(event.target.value)
                            setCurrentOrganizationId(event.target.value)
                            void load(event.target.value)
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
            <form className="invite-card template-form" onSubmit={createTemplate}>
                <h2>Add a Twilio Content template</h2>
                <div>
                    <label>
                        Content SID
                        <input
                            value={contentSid}
                            onChange={(event) => setContentSid(event.target.value)}
                            placeholder="HX..."
                            required
                        />
                    </label>
                    <label>
                        Friendly name
                        <input
                            value={friendlyName}
                            onChange={(event) => setFriendlyName(event.target.value)}
                            required
                        />
                    </label>
                    <label>
                        Language
                        <input value={language} onChange={(event) => setLanguage(event.target.value)} required />
                    </label>
                    <label>
                        Category
                        <select value={category} onChange={(event) => setCategory(event.target.value)}>
                            <option>UTILITY</option>
                            <option>AUTHENTICATION</option>
                            <option>MARKETING</option>
                        </select>
                    </label>
                    <label>
                        Variables
                        <input
                            value={variables}
                            onChange={(event) => setVariables(event.target.value)}
                            placeholder="name, ticketNumber"
                        />
                    </label>
                    <button className="auth-submit">Save</button>
                </div>
            </form>
            {message && (
                <p className="auth-muted" role="status">
                    {message}
                </p>
            )}
            <section className="members-card" aria-label="WhatsApp templates">
                <h2>Connected templates</h2>
                {templates.map((template) => (
                    <article key={template.id}>
                        <div>
                            <strong>{template.friendlyName}</strong>
                            <small>
                                {template.contentSid} · {template.language} · {template.category}
                                {template.rejectionReason ? ` · ${template.rejectionReason}` : ''}
                            </small>
                        </div>
                        <span className={`member-status ${template.status.toLowerCase()}`}>{template.status}</span>
                        {template.status === 'DRAFT' || template.status === 'REJECTED' ? (
                            <button onClick={() => void submitTemplate(template.id)}>Submit</button>
                        ) : (
                            <button onClick={() => void syncTemplate(template.id)}>Sync</button>
                        )}
                    </article>
                ))}
                {!templates.length && <p className="auth-muted">No templates connected yet.</p>}
            </section>
        </>
    )
}
