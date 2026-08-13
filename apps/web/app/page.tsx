import { OrganizationSwitcher } from './components/organization-switcher'
import { SessionGate } from './components/session-gate'

const kpis = [
    ['Messages handled', '12,480', '+9% vs prior period'],
    ['Automation rate', '78%', '+4pp vs prior period'],
    ['Avg first response', '38s', '-12s vs prior period'],
    ['CSAT score', '4.6 / 5', '+0.1 vs prior period'],
    ['Active channels', '8 / 8', 'All channels healthy'],
    ['Open handoffs', '6', '2 need attention'],
]

const channels = [
    ['WhatsApp', '8,924', '1.2s', '0.1%', 'Healthy'],
    ['Instagram', '2,184', '1.6s', '0.2%', 'Healthy'],
    ['Web chat', '918', '1.1s', '0.0%', 'Healthy'],
    ['Facebook', '454', '2.3s', '0.4%', 'Degraded'],
]

export default function HomePage() {
    return (
        <SessionGate>
        <div className="console-shell">
            <aside className="console-rail" aria-label="Main navigation">
                <a className="console-brand" href="/"><b>N</b><span>Nuvrenta</span></a>
                <nav className="console-nav">
                    <a className="active" href="/"><i>▦</i><span>Overview</span></a>
                    <a href="/inbox"><i>□</i><span>Inbox</span><em>12</em></a>
                    <a href="/helpdesk"><i>?</i><span>Helpdesk</span></a>
                    <a href="/receptionist"><i>◷</i><span>Appointments</span></a>
                    <a href="/restaurant"><i>☆</i><span>Restaurant</span></a>
                    <a href="#flows"><i>⌘</i><span>Automation Flows</span></a>
                    <a href="/crm"><i>♙</i><span>CRM</span></a>
                    <a href="#analytics"><i>▥</i><span>Analytics</span></a>
                    <a href="/templates"><i>⌁</i><span>Templates</span></a>
                    <a href="/billing"><i>▭</i><span>Billing</span></a>
                    <a href="/settings/members"><i>⚙</i><span>Settings</span></a>
                    <a href="/admin"><i>▣</i><span>Operations</span></a>
                </nav>
                <div className="rail-user"><b>YU</b><span>Yayis</span></div>
            </aside>

            <div className="console-content">
                <div className="system-strip"><span><i />all systems normal</span><b>|</b><span>env <strong>prod</strong></span><span>region <strong>af-south-1</strong></span><span>build <strong>v2.14.3</strong></span><span>uptime <strong>99.98%</strong></span><kbd>Ctrl K</kbd></div>
                <header className="console-toolbar">
                    <OrganizationSwitcher />
                    <h1>Overview</h1>
                    <div className="toolbar-actions"><label><span>⌕</span><input placeholder="Search..." /></label><button aria-label="Notifications">♧<i /></button><button className="new-flow">＋ New flow</button><button className="avatar">YU</button></div>
                </header>

                <main className="console-main">
                    <div className="overview-meta"><span>Live operations for <b>Nuvrenta</b> · 3 of 4 workspaces fully healthy</span><div><button>1h</button><button className="selected">24h</button><button>7d</button><button>30d</button></div></div>

                    <section className="console-hero" aria-labelledby="hero-title">
                        <div className="hero-copy"><p><i />NUVRENTA COMMAND CENTER</p><h2 id="hero-title">Turn every conversation into momentum.</h2><span>Your automations are live, your channels are connected, and your team has a clear view of what needs attention next.</span><div><button>Launch flow builder ↗</button><a className="hero-button" href="/inbox">Open live inbox</a></div></div>
                        <div className="hero-icon-row" aria-hidden="true"><b>◌</b><b>⊕</b><b>△</b></div>
                        <div className="flow-stack" aria-hidden="true"><article><i /><div><strong>New message</strong><span>WhatsApp trigger</span></div></article><article><i /><div><strong>Smart reply</strong><span>AI assistant</span></div></article><article><i /><div><strong>Team handoff</strong><span>Human support</span></div></article></div>
                        <div className="hero-carousel" aria-label="Nigerian businesses using Nuvrenta"><div className="carousel-dots"><i /><i /><i /></div><div className="carousel-controls"><button>‹</button><button>›</button></div><article className="slide fashion"><img src="/images/nigerian-fashion-business.webp" width="960" height="640" alt="Nigerian fashion business owner managing customer messages" /><div><strong>Sell faster on every channel.</strong><span>FASHION &amp; RETAIL</span></div></article><article className="slide restaurant" aria-hidden="true"><img src="/images/nigerian-restaurant-business.webp" width="960" height="640" alt="" loading="lazy" /><div><strong>Keep orders moving.</strong><span>RESTAURANTS &amp; HOSPITALITY</span></div></article><article className="slide clinic" aria-hidden="true"><img src="/images/nigerian-clinic-business.webp" width="960" height="640" alt="" loading="lazy" /><div><strong>Appointments, without the chase.</strong><span>CLINICS &amp; SERVICES</span></div></article></div>
                    </section>

                    <section className="kpi-grid" aria-label="Key performance indicators">{kpis.map(([label, value, note]) => <article key={label}><span>{label}</span><strong>{value}</strong><small>{note}</small></article>)}</section>
                    <section className="operations-grid">
                        <div className="operations-left"><article className="panel throughput"><header><b>Throughput vs errors</b><span>msgs/min · peaks in amber</span></header><div className="bar-chart">{[38, 52, 48, 65, 43, 70, 58, 76, 69, 90, 76, 64, 84, 57, 72, 48].map((height, index) => <i key={index} style={{ height: `${height}%` }} />)}</div><footer><span>00:00</span><span>06:00</span><span>12:00</span><span>18:00</span><span>now</span></footer></article>
                            <article className="panel channel-health"><h3>Channel health</h3><div className="channel-row channel-head"><span>channel</span><span>msgs</span><span>p95</span><span>err</span><span>state</span></div>{channels.map((channel) => <div className="channel-row" key={channel[0]}>{channel.map((item, index) => <span className={index === 4 ? item.toLowerCase() : ''} key={item}>{item}</span>)}</div>)}</article>
                        </div>
                        <div className="operations-right"><article className="panel human-panel"><header><b>Needs a human</b><span>6 open</span></header><a href="#inbox"><b>Amaka Okoye</b> · Delivery question <small>2m</small></a><a href="#inbox"><b>Jide&apos;s Kitchen</b> · Refund request <small>8m</small></a><a href="#inbox"><b>Adebola Clinic</b> · Appointment change <small>13m</small></a></article><article className="panel alerts-panel"><h3>Alerts &amp; deploys</h3><p><i />WhatsApp template approved <small>4m ago</small></p><p><i />New flow published: Order update <small>18m ago</small></p><p><i />Facebook latency elevated <small>32m ago</small></p></article></div>
                    </section>
                </main>
            </div>
        </div>
        </SessionGate>
    )
}
