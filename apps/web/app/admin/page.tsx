import { AdminPanel } from '../components/admin-panel'
import { ConsoleShell } from '../components/console-shell'
import { SessionGate } from '../components/session-gate'

export default function AdminPage() {
    return (
        <SessionGate>
            <ConsoleShell
                eyebrow="INTERNAL OPERATIONS"
                title="Super admin"
                description="Tenant, queue, provider, and failure visibility for the Helpdesk pilot."
            >
                <AdminPanel />
            </ConsoleShell>
        </SessionGate>
    )
}
