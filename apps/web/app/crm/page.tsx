import { ConsoleShell } from '../components/console-shell'
import { CrmPanel } from '../components/crm-panel'
import { SessionGate } from '../components/session-gate'

export default function CrmPage() {
    return (
        <SessionGate>
            <ConsoleShell
                eyebrow="AI CRM"
                title="Sales pipeline"
                description="Turn WhatsApp conversations into tenant-safe leads, deals, follow-ups, and shared contact history."
            >
                <CrmPanel />
            </ConsoleShell>
        </SessionGate>
    )
}
