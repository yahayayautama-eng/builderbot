'use client'

import { useEffect, useState } from 'react'

import { apiFetch, currentOrganizationId, setCurrentOrganizationId } from '../lib/api'

type OrganizationMembership = {
    organization: { id: string; name: string; slug: string }
    role: { name: string }
    status: string
}

export function OrganizationSwitcher() {
    const [organizations, setOrganizations] = useState<OrganizationMembership[]>([])
    const [selectedId, setSelectedId] = useState('')

    useEffect(() => {
        apiFetch<OrganizationMembership[]>('/api/v1/users/me/organizations').then((items) => {
            const active = items.filter((item) => item.status === 'ACTIVE')
            setOrganizations(active)
            const saved = currentOrganizationId()
            const selected = active.find((item) => item.organization.id === saved)?.organization.id ?? active[0]?.organization.id ?? ''
            if (selected) {
                setSelectedId(selected)
                setCurrentOrganizationId(selected)
            }
        }).catch(() => undefined)
    }, [])

    return (
        <label className="workspace-select">
            <b>N</b>
            <span className="sr-only">Organization</span>
            <select value={selectedId} onChange={(event) => { setSelectedId(event.target.value); setCurrentOrganizationId(event.target.value) }} aria-label="Organization">
                {organizations.map(({ organization, role }) => <option value={organization.id} key={organization.id}>{organization.name} · {role.name}</option>)}
            </select>
        </label>
    )
}
