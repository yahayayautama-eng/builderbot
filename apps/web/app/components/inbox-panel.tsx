'use client'

import { useEffect, useState, type FormEvent } from 'react'

import { apiFetch, currentOrganizationId, setCurrentOrganizationId } from '../lib/api'

type Organization = { organization: { id: string; name: string }; status: string }
type Member = { user: { id: string; name: string | null; email: string }; status: string }
type Template = { id: string; friendlyName: string; status: string }
type Conversation = {
    id: string
    status: string
    contact: { name: string | null; externalId: string }
    channelAccount: { provider: string; displayName: string | null }
    assignedUser: { id: string; name: string | null; email: string } | null
    messages: { id: string; text: string | null; direction: string; createdAt: string }[]
}
type ConversationDetail = Conversation & {
    messages: { id: string; text: string | null; direction: string; status: string; createdAt: string }[]
}

export function InboxPanel() {
    const [organizationId, setOrganizationId] = useState('')
    const [organizations, setOrganizations] = useState<Organization[]>([])
    const [members, setMembers] = useState<Member[]>([])
    const [templates, setTemplates] = useState<Template[]>([])
    const [conversations, setConversations] = useState<Conversation[]>([])
    const [selected, setSelected] = useState<ConversationDetail | null>(null)
    const [error, setError] = useState('')
    const [assignedUserId, setAssignedUserId] = useState('')
    const [messageText, setMessageText] = useState('')
    const [sending, setSending] = useState(false)
    const [templateId, setTemplateId] = useState('')
    const [templateVariables, setTemplateVariables] = useState('{}')

    async function loadConversation(id: string, conversationId: string) {
        const conversation = await apiFetch<ConversationDetail>(
            `/api/v1/organizations/${id}/conversations/${conversationId}`,
            { headers: { 'x-organization-id': id } }
        )
        setSelected(conversation)
        setAssignedUserId(conversation.assignedUser?.id ?? '')
    }

    async function loadConversations(id: string) {
        const [items, organizationMembers, templateItems] = await Promise.all([
            apiFetch<Conversation[]>(`/api/v1/organizations/${id}/conversations?status=ACTIVE`, {
                headers: { 'x-organization-id': id },
            }),
            apiFetch<Member[]>(`/api/v1/organizations/${id}/memberships`, { headers: { 'x-organization-id': id } }),
            apiFetch<Template[]>(`/api/v1/organizations/${id}/message-templates`, {
                headers: { 'x-organization-id': id },
            }),
        ])
        setConversations(items)
        setMembers(organizationMembers.filter((member) => member.status === 'ACTIVE'))
        setTemplates(templateItems.filter((template) => template.status === 'APPROVED'))
        if (items[0]) await loadConversation(id, items[0].id)
        else {
            setSelected(null)
            setAssignedUserId('')
        }
    }

    async function updateHandoff(status: 'ACTIVE' | 'HANDED_OFF') {
        if (!selected) return
        try {
            await apiFetch(`/api/v1/organizations/${organizationId}/conversations/${selected.id}/handoff`, {
                method: 'PATCH',
                headers: { 'x-organization-id': organizationId },
                body: JSON.stringify({
                    status,
                    assignedUserId: status === 'HANDED_OFF' ? assignedUserId || null : null,
                }),
            })
            await loadConversations(organizationId)
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : 'Unable to update handoff')
        }
    }

    async function sendMessage(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        if (!selected || !messageText.trim()) return
        setSending(true)
        setError('')
        try {
            const variables = templateId ? JSON.parse(templateVariables) : undefined
            await apiFetch('/api/v1/organizations/' + organizationId + '/conversations/' + selected.id + '/messages', {
                method: 'POST',
                headers: { 'x-organization-id': organizationId },
                body: JSON.stringify(templateId ? { templateId, variables } : { text: messageText }),
            })
            setMessageText('')
            setTemplateId('')
            setTemplateVariables('{}')
            await loadConversation(organizationId, selected.id)
            await loadConversations(organizationId)
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : 'Unable to send message')
        } finally {
            setSending(false)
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
                    void loadConversations(id)
                }
            })
            .catch((cause) => setError(cause instanceof Error ? cause.message : 'Unable to load inbox'))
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
                            void loadConversations(id)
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
            <section className="inbox-layout" aria-label="Shared inbox">
                <div className="inbox-list">
                    <header>
                        <strong>Open conversations</strong>
                        <span>{conversations.length}</span>
                    </header>
                    {conversations.map((conversation) => (
                        <button
                            className={`inbox-row ${selected?.id === conversation.id ? 'selected' : ''}`}
                            key={conversation.id}
                            onClick={() => void loadConversation(organizationId, conversation.id)}
                        >
                            <b>{conversation.contact.name || conversation.contact.externalId}</b>
                            <small>
                                {conversation.channelAccount.displayName || conversation.channelAccount.provider} ·{' '}
                                {conversation.messages[0]?.text || 'No text'}
                            </small>
                        </button>
                    ))}
                    {!conversations.length && <p className="auth-muted">No active conversations yet.</p>}
                </div>
                <article className="inbox-thread">
                    {selected ? (
                        <>
                            <header>
                                <div>
                                    <strong>{selected.contact.name || selected.contact.externalId}</strong>
                                    <small>
                                        {selected.channelAccount.displayName || selected.channelAccount.provider}
                                    </small>
                                </div>
                                <div className="handoff-controls">
                                    <label className="sr-only" htmlFor="assignee">
                                        Assign agent
                                    </label>
                                    <select
                                        id="assignee"
                                        value={assignedUserId}
                                        onChange={(event) => setAssignedUserId(event.target.value)}
                                    >
                                        <option value="">Unassigned</option>
                                        {members.map((member) => (
                                            <option value={member.user.id} key={member.user.id}>
                                                {member.user.name || member.user.email}
                                            </option>
                                        ))}
                                    </select>
                                    <button
                                        onClick={() =>
                                            void updateHandoff(
                                                selected.status === 'HANDED_OFF' ? 'ACTIVE' : 'HANDED_OFF'
                                            )
                                        }
                                    >
                                        {selected.status === 'HANDED_OFF' ? 'Resume automation' : 'Hand off'}
                                    </button>
                                    <span className="member-status active">{selected.status}</span>
                                </div>
                            </header>
                            <div className="thread-messages">
                                {selected.messages.map((message) => (
                                    <p className={message.direction === 'OUTBOUND' ? 'outbound' : ''} key={message.id}>
                                        {message.text || '[non-text message]'}
                                    </p>
                                ))}
                            </div>
                            {selected.status === 'HANDED_OFF' ? (
                                <form className="inbox-reply" onSubmit={(event) => void sendMessage(event)}>
                                    <label htmlFor="reply-template">
                                        Reply mode
                                        <select
                                            id="reply-template"
                                            value={templateId}
                                            onChange={(event) => setTemplateId(event.target.value)}
                                        >
                                            <option value="">Freeform reply</option>
                                            {templates.map((template) => (
                                                <option value={template.id} key={template.id}>
                                                    {template.friendlyName}
                                                </option>
                                            ))}
                                        </select>
                                    </label>
                                    {templateId ? (
                                        <>
                                            <label htmlFor="template-variables">Variables JSON</label>
                                            <textarea
                                                id="template-variables"
                                                rows={2}
                                                value={templateVariables}
                                                onChange={(event) => setTemplateVariables(event.target.value)}
                                                placeholder='{"1":"Ada"}'
                                            />
                                        </>
                                    ) : (
                                        <>
                                            <label htmlFor="reply">Reply</label>
                                            <textarea
                                                id="reply"
                                                rows={3}
                                                value={messageText}
                                                onChange={(event) => setMessageText(event.target.value)}
                                                placeholder="Write a reply"
                                            />
                                        </>
                                    )}
                                    <button type="submit" disabled={sending || (!templateId && !messageText.trim())}>
                                        {sending ? 'Sending…' : 'Send reply'}
                                    </button>
                                </form>
                            ) : (
                                <p className="auth-muted">Hand off this conversation to enable manual replies.</p>
                            )}
                        </>
                    ) : (
                        <div className="inbox-empty">Select a conversation</div>
                    )}
                </article>
            </section>
        </>
    )
}
