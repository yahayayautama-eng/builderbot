import { ConsoleShell } from './components/console-shell'
import { OverviewPanel } from './components/overview-panel'
import { SessionGate } from './components/session-gate'

export default function HomePage() {
    return (
        <SessionGate>
            <ConsoleShell title="Overview">
                <OverviewPanel />
            </ConsoleShell>
        </SessionGate>
    )
}
