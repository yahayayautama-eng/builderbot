import { ConsoleShell } from '../components/console-shell'
import { HelpdeskPanel } from '../components/helpdesk-panel'
import { SessionGate } from '../components/session-gate'

export default function HelpdeskPage() {
    return (
        <SessionGate>
            <ConsoleShell
                eyebrow="INTERNAL ICT OPERATIONS"
                title="Helpdesk"
                description="Create, assign, and resolve support tickets for your organization."
            >
                <HelpdeskPanel />
            </ConsoleShell>
        </SessionGate>
    )
}
