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
        <main
            style={{
                maxWidth: 960,
                margin: '0 auto',
                padding: '4rem 1.5rem',
                fontFamily: 'system-ui, sans-serif',
                lineHeight: 1.6,
            }}
        >
            <header style={{ textAlign: 'center', marginBottom: '3rem' }}>
                <p style={{ letterSpacing: '0.08em', textTransform: 'uppercase', fontSize: '0.8rem', color: '#666' }}>
                    Nuvrenta
                </p>
                <h1 style={{ fontSize: '2.5rem', margin: '0.5rem 0' }}>
                    Run your business on WhatsApp, with AI doing the busywork
                </h1>
                <p style={{ fontSize: '1.15rem', color: '#444', maxWidth: 640, margin: '1rem auto' }}>
                    One multi-tenant platform for a WhatsApp-native helpdesk, CRM, receptionist, and restaurant ordering
                    system.
                </p>
                <a
                    href={`${consoleUrl}/login`}
                    style={{
                        display: 'inline-block',
                        marginTop: '1rem',
                        padding: '0.75rem 1.75rem',
                        background: '#111',
                        color: '#fff',
                        borderRadius: 8,
                        textDecoration: 'none',
                        fontWeight: 600,
                    }}
                >
                    Sign in to your console
                </a>
            </header>

            <section
                style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                    gap: '1.5rem',
                    marginBottom: '3rem',
                }}
            >
                {features.map((feature) => (
                    <article
                        key={feature.title}
                        style={{ border: '1px solid #e5e5e5', borderRadius: 12, padding: '1.5rem' }}
                    >
                        <h2 style={{ fontSize: '1.1rem', marginBottom: '0.5rem' }}>{feature.title}</h2>
                        <p style={{ color: '#555', fontSize: '0.95rem' }}>{feature.body}</p>
                    </article>
                ))}
            </section>

            <footer style={{ textAlign: 'center', color: '#888', fontSize: '0.85rem' }}>
                <a href={`${consoleUrl}/privacy`} style={{ color: 'inherit', marginRight: '1rem' }}>
                    Privacy
                </a>
                <a href={`${consoleUrl}/terms`} style={{ color: 'inherit' }}>
                    Terms
                </a>
            </footer>
        </main>
    )
}
