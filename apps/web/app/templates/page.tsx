import { ConsoleShell } from '../components/console-shell'
import { SessionGate } from '../components/session-gate'
import { TemplatesPanel } from '../components/templates-panel'

export default function TemplatesPage() {
    return (
        <SessionGate>
            <ConsoleShell
                eyebrow="MESSAGING SETTINGS"
                title="WhatsApp templates"
                description="Track approved templates used outside the 24-hour WhatsApp service window."
            >
                <TemplatesPanel />
            </ConsoleShell>
        </SessionGate>
    )
}
