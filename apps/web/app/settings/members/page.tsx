import { ConsoleShell } from '../../components/console-shell'
import { MembersPanel } from '../../components/members-panel'
import { SessionGate } from '../../components/session-gate'

export default function MembersPage() {
    return (
        <SessionGate>
            <ConsoleShell
                eyebrow="WORKSPACE SETTINGS"
                title="Members"
                description="Manage access to your organization."
            >
                <MembersPanel />
            </ConsoleShell>
        </SessionGate>
    )
}
