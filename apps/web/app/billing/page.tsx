import { BillingPanel } from '../components/billing-panel'
import { ConsoleShell } from '../components/console-shell'
import { SessionGate } from '../components/session-gate'

export default function BillingPage() {
    return (
        <SessionGate>
            <ConsoleShell
                eyebrow="COMMERCIAL HARDENING"
                title="Billing & onboarding"
                description="Manage the organization trial, plan limits, usage, and launch checklist."
            >
                <BillingPanel />
            </ConsoleShell>
        </SessionGate>
    )
}
