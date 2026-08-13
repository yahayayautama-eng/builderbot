'use client'

import { useEffect, useState, type FormEvent } from 'react'

import { apiFetch, currentOrganizationId, setCurrentOrganizationId } from '../lib/api'

type Organization = { organization: { id: string; name: string }; status: string }
type Membership = {
    id: string
    status: string
    user: { email: string; name: string | null }
    role: { id: string; name: string }
}
type Role = { id: string; name: string }

export function MembersPanel() {
    const [organizationId, setOrganizationId] = useState('')
    const [organizations, setOrganizations] = useState<Organization[]>([])
    const [members, setMembers] = useState<Membership[]>([])
    const [roles, setRoles] = useState<Role[]>([])
    const [email, setEmail] = useState('')
    const [roleId, setRoleId] = useState('')
    const [message, setMessage] = useState('')

    async function load(organization: string) {
        const [memberItems, roleItems] = await Promise.all([
            apiFetch<Membership[]>(`/api/v1/organizations/${organization}/memberships`, {
                headers: { 'x-organization-id': organization },
            }),
            apiFetch<Role[]>(`/api/v1/organizations/${organization}/roles`, {
                headers: { 'x-organization-id': organization },
            }),
        ])
        setMembers(memberItems)
        setRoles(roleItems)
        setRoleId((current) => current || roleItems[0]?.id || '')
    }

    useEffect(() => {
        apiFetch<Organization[]>('/api/v1/users/me/organizations')
            .then((items) => {
                const active = items.filter((item) => item.status === 'ACTIVE')
                setOrganizations(active)
                const selected =
                    active.find((item) => item.organization.id === currentOrganizationId())?.organization.id ??
                    active[0]?.organization.id ??
                    ''
                if (selected) {
                    setOrganizationId(selected)
                    setCurrentOrganizationId(selected)
                    void load(selected)
                }
            })
            .catch((cause) => setMessage(cause instanceof Error ? cause.message : 'Unable to load organizations'))
    }, [])

    async function invite(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        if (!organizationId || !roleId) return
        try {
            await apiFetch(`/api/v1/organizations/${organizationId}/memberships`, {
                method: 'POST',
                headers: { 'x-organization-id': organizationId },
                body: JSON.stringify({ email, roleId }),
            })
            setEmail('')
            setMessage('Invitation recorded.')
            await load(organizationId)
        } catch (cause) {
            setMessage(cause instanceof Error ? cause.message : 'Unable to invite member')
        }
    }

    async function changeStatus(id: string, status: 'ACTIVE' | 'SUSPENDED') {
        await apiFetch(`/api/v1/organizations/${organizationId}/memberships/${id}`, {
            method: 'PATCH',
            headers: { 'x-organization-id': organizationId },
            body: JSON.stringify({ status }),
        })
        await load(organizationId)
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
            <form className="invite-card" onSubmit={invite}>
                <h2>Invite a member</h2>
                <div>
                    <label>
                        Email
                        <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} required />
                    </label>
                    <label>
                        Role
                        <select value={roleId} onChange={(event) => setRoleId(event.target.value)} required>
                            {roles.map((role) => (
                                <option key={role.id} value={role.id}>
                                    {role.name}
                                </option>
                            ))}
                        </select>
                    </label>
                    <button className="auth-submit">Invite</button>
                </div>
            </form>
            {message && (
                <p className="auth-muted" role="status">
                    {message}
                </p>
            )}
            <section className="members-card" aria-label="Organization members">
                <h2>Current members</h2>
                {members.map((member) => (
                    <article key={member.id}>
                        <div>
                            <strong>{member.user.name || member.user.email}</strong>
                            <small>
                                {member.user.email} · {member.role.name}
                            </small>
                        </div>
                        <span className={`member-status ${member.status.toLowerCase()}`}>{member.status}</span>
                        {member.status === 'ACTIVE' ? (
                            <button onClick={() => void changeStatus(member.id, 'SUSPENDED')}>Suspend</button>
                        ) : (
                            <button onClick={() => void changeStatus(member.id, 'ACTIVE')}>Activate</button>
                        )}
                    </article>
                ))}
            </section>
        </>
    )
}
