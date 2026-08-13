const consoleUrl = process.env.NEXT_PUBLIC_CONSOLE_URL ?? 'http://localhost:3000'

const features = [
    {
        title: 'AI Helpdesk',
        body: 'Tickets, SLAs, and a knowledge base that answers WhatsApp questions automatically, escalating to a human only when it should.',
    },
    {
        title: 'CRM',
        body: 'Every WhatsApp conversation becomes a tracked lead and deal, moving through your pipeline without manual entry.',
    },
    {
        title: 'Receptionist',
        body: 'Customers book real appointments against real staff availability, over WhatsApp, with reminders sent automatically.',
    },
    {
        title: 'Restaurant ordering',
        body: 'Publish a menu, take orders, and track the kitchen queue, all inside the same WhatsApp thread.',
    },
]

export default function LandingPage() {
    return (
        <main className="landing-main">
            <header className="landing-header">
                <p className="landing-eyebrow">Nuvrenta</p>
                <h1 className="landing-title">Run your business on WhatsApp, with AI doing the busywork</h1>
                <p className="landing-subtitle">
                    One multi-tenant platform for a WhatsApp-native helpdesk, CRM, receptionist, and restaurant ordering
                    system.
                </p>
                <a className="landing-cta" href={`${consoleUrl}/login`}>
                    Sign in to your console
                </a>
            </header>

            <section className="landing-features">
                {features.map((feature) => (
                    <article className="landing-feature" key={feature.title}>
                        <h2>{feature.title}</h2>
                        <p>{feature.body}</p>
                    </article>
                ))}
            </section>

            <footer className="landing-footer">
                <a href={`${consoleUrl}/privacy`}>Privacy</a>
                <a href={`${consoleUrl}/terms`}>Terms</a>
            </footer>
        </main>
    )
}
