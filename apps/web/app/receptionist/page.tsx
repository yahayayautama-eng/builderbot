import { ConsoleShell } from '../components/console-shell'
import { ReceptionistPanel } from '../components/receptionist-panel'
import { SessionGate } from '../components/session-gate'

export default function ReceptionistPage() {
    return (
        <SessionGate>
            <ConsoleShell
                eyebrow="AI RECEPTIONIST"
                title="Appointments"
                description="Configure services and staff, then let the WhatsApp receptionist offer only real availability."
            >
                <ReceptionistPanel />
            </ConsoleShell>
        </SessionGate>
    )
}
