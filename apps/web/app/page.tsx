import { OrganizationSwitcher } from './components/organization-switcher'
import { OverviewPanel } from './components/overview-panel'
import { SessionGate } from './components/session-gate'

export default function HomePage() {
    return (
        <SessionGate>
            <div className="console-shell">
                <aside className="console-rail" aria-label="Main navigation">
                    <a className="console-brand" href="/">
                        <b>N</b>
                        <span>Nuvrenta</span>
                    </a>
                    <nav className="console-nav">
                        <a className="active" href="/">
                            <i>▦</i>
                            <span>Overview</span>
                        </a>
                        <a href="/inbox">
                            <i>□</i>
                            <span>Inbox</span>
                        </a>
                        <a href="/helpdesk">
                            <i>?</i>
                            <span>Helpdesk</span>
                        </a>
                        <a href="/receptionist">
                            <i>◷</i>
                            <span>Appointments</span>
                        </a>
                        <a href="/restaurant">
                            <i>☆</i>
                            <span>Restaurant</span>
                        </a>
                        <a href="/crm">
                            <i>♙</i>
                            <span>CRM</span>
                        </a>
                        <a href="/templates">
                            <i>⌁</i>
                            <span>Templates</span>
                        </a>
                        <a href="/billing">
                            <i>▭</i>
                            <span>Billing</span>
                        </a>
                        <a href="/settings/members">
                            <i>⚙</i>
                            <span>Settings</span>
                        </a>
                        <a href="/admin">
                            <i>▣</i>
                            <span>Operations</span>
                        </a>
                    </nav>
                </aside>

                <div className="console-content">
                    <header className="console-toolbar">
                        <OrganizationSwitcher />
                        <h1>Overview</h1>
                    </header>

                    <main className="console-main">
                        <OverviewPanel />
                    </main>
                </div>
            </div>
        </SessionGate>
    )
}
