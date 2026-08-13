import type { ReactNode } from 'react'

export type WorkspaceShellProps = {
    children: ReactNode
}

export function WorkspaceShell({ children }: WorkspaceShellProps): ReactNode {
    return (
        <div className="workspace-shell">
            <aside className="workspace-sidebar" aria-label="Workspace navigation">
                <a className="workspace-brand" href="/" aria-label="Nuvrenta home">
                    <span className="brand-mark" aria-hidden="true">N</span>
                    <span>Nuvrenta</span>
                </a>
                <p className="workspace-label">Workspace</p>
                <nav>
                    <a className="is-active" href="/" aria-current="page"><span className="nav-icon" aria-hidden="true">OV</span>Overview</a>
                    <a href="#reception"><span className="nav-icon" aria-hidden="true">AI</span>AI Reception</a>
                    <a href="#crm"><span className="nav-icon" aria-hidden="true">CR</span>CRM</a>
                    <a href="#helpdesk"><span className="nav-icon" aria-hidden="true">HD</span>Helpdesk</a>
                </nav>
                <div className="sidebar-footer">
                    <a href="/settings"><span className="nav-icon" aria-hidden="true">ST</span>Settings</a>
                    <div className="workspace-user"><span className="user-avatar">Y</span><span><strong>Yayis</strong><small>Owner</small></span></div>
                </div>
            </aside>
            <main className="workspace-main">{children}</main>
        </div>
    )
}
