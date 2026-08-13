'use client'

import { useEffect, useState } from 'react'

import { apiFetch, currentOrganizationId, setCurrentOrganizationId } from '../lib/api'

type Organization = { organization: { id: string; name: string }; status: string }
type Plan = { key: string; name: string; monthlyPriceKobo: number; trialDays: number; limits: Record<string, number> }
type Billing = {
    snapshot: {
        subscription: { status: string; trialEndsAt: string | null; currentPeriodEnd: string; plan: Plan }
        usage: { aiCostNgn: number; members: number; channels: number; conversations: number }
    } | null
    plans: Plan[]
}
type Onboarding = { id: string; completedSteps: unknown }

const steps = ['connect-channel', 'configure-helpdesk', 'invite-team', 'test-pilot']

export function BillingPanel() {
    const [organizationId, setOrganizationId] = useState('')
    const [organizations, setOrganizations] = useState<Organization[]>([])
    const [billing, setBilling] = useState<Billing | null>(null)
    const [onboarding, setOnboarding] = useState<Onboarding | null>(null)
    const [error, setError] = useState('')

    async function load(id: string) {
        const headers = { 'x-organization-id': id }
        const [billingState, onboardingState] = await Promise.all([
            apiFetch<Billing>(`/api/v1/organizations/${id}/billing`, { headers }),
            apiFetch<Onboarding | null>(`/api/v1/organizations/${id}/onboarding`, { headers }),
        ])
        setBilling(billingState)
        setOnboarding(onboardingState)
    }

    async function updateSteps(next: string[]) {
        try {
            const state = await apiFetch<Onboarding>(`/api/v1/organizations/${organizationId}/onboarding`, {
                method: 'PATCH',
                headers: { 'x-organization-id': organizationId },
                body: JSON.stringify({ completedSteps: next }),
            })
            setOnboarding(state)
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : 'Unable to update onboarding')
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
            .catch((cause) => setError(cause instanceof Error ? cause.message : 'Unable to load billing'))
    }, [])

    const completed = Array.isArray(onboarding?.completedSteps)
        ? onboarding.completedSteps.filter((step): step is string => typeof step === 'string')
        : []
    const activePlan = billing?.snapshot?.subscription.plan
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
            <section className="billing-grid">
                <article className="helpdesk-create">
                    <h2>Current plan</h2>
                    <p className="billing-plan">
                        {activePlan?.name ?? 'No plan'}{' '}
                        <span>{billing?.snapshot?.subscription.status ?? 'NOT_CONFIGURED'}</span>
                    </p>
                    <p className="auth-muted">
                        {billing?.snapshot?.subscription.trialEndsAt
                            ? `Trial ends ${new Date(billing.snapshot.subscription.trialEndsAt).toLocaleDateString()}`
                            : 'Configure a Paystack-backed plan when ready.'}
                    </p>
                </article>
                <article className="helpdesk-create">
                    <h2>Usage this month</h2>
                    <ul className="receptionist-list">
                        <li>
                            <b>AI spend</b>
                            <span>₦{billing?.snapshot?.usage.aiCostNgn.toLocaleString() ?? '0'}</span>
                        </li>
                        <li>
                            <b>Members</b>
                            <span>
                                {billing?.snapshot?.usage.members ?? 0} / {activePlan?.limits.maxMembers ?? '—'}
                            </span>
                        </li>
                        <li>
                            <b>Channels</b>
                            <span>
                                {billing?.snapshot?.usage.channels ?? 0} / {activePlan?.limits.maxChannels ?? '—'}
                            </span>
                        </li>
                        <li>
                            <b>Conversations</b>
                            <span>{billing?.snapshot?.usage.conversations ?? 0}</span>
                        </li>
                    </ul>
                </article>
            </section>
            <section className="helpdesk-create">
                <h2>Launch checklist</h2>
                <div className="billing-checklist">
                    {steps.map((step) => (
                        <label key={step}>
                            <input
                                type="checkbox"
                                checked={completed.includes(step)}
                                onChange={(event) =>
                                    void updateSteps(
                                        event.target.checked
                                            ? [...completed, step]
                                            : completed.filter((item) => item !== step)
                                    )
                                }
                            />
                            {step.replaceAll('-', ' ')}
                        </label>
                    ))}
                </div>
            </section>
            <section className="helpdesk-create">
                <h2>Available plans</h2>
                <ul className="receptionist-list">
                    {billing?.plans.map((plan) => (
                        <li key={plan.key}>
                            <b>{plan.name}</b>
                            <span>
                                {plan.monthlyPriceKobo
                                    ? `₦${(plan.monthlyPriceKobo / 100).toLocaleString()} / month`
                                    : 'Pilot / configure price'}
                            </span>
                        </li>
                    ))}
                </ul>
            </section>
        </>
    )
}
