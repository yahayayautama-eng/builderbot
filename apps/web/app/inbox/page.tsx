import { ConsoleShell } from '../components/console-shell'
import { InboxPanel } from '../components/inbox-panel'
import { SessionGate } from '../components/session-gate'

export default function InboxPage() {
    return (
        <SessionGate>
            <ConsoleShell
                eyebrow="CUSTOMER OPERATIONS"
                title="Shared inbox"
                description="Review conversations stored from your connected channels."
            >
                <InboxPanel />
            </ConsoleShell>
        </SessionGate>
    )
}
