import { ConsoleShell } from '../components/console-shell'
import { RestaurantPanel } from '../components/restaurant-panel'
import { SessionGate } from '../components/session-gate'

export default function RestaurantPage() {
    return (
        <SessionGate>
            <ConsoleShell
                eyebrow="RESTAURANT COMMERCE"
                title="Menu to order flow"
                description="Publish a menu, track stock, receive orders, and move the kitchen queue without crossing organization boundaries."
            >
                <RestaurantPanel />
            </ConsoleShell>
        </SessionGate>
    )
}
