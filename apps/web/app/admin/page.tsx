import { AdminPanel } from '../components/admin-panel'
import { SessionGate } from '../components/session-gate'

export default function AdminPage() {
    return <SessionGate><AdminPanel /></SessionGate>
}
