const consoleUrl = process.env.NEXT_PUBLIC_CONSOLE_URL ?? 'http://localhost:3000'

const services = [
    {
        number: '01',
        title: 'AI Helpdesk',
        body: 'Answer WhatsApp questions from your knowledge base, manage tickets and SLAs, and hand sensitive conversations to your team.',
        outcome: 'Faster support, fewer missed requests',
    },
    {
        number: '02',
        title: 'WhatsApp CRM',
        body: 'Turn conversations into tracked contacts, leads, deals, notes, and follow-up tasks without copying customer details by hand.',
        outcome: 'A sales pipeline that updates itself',
    },
    {
        number: '03',
        title: 'AI Receptionist',
        body: 'Let customers book real services against real staff availability, then send confirmations and appointment reminders automatically.',
        outcome: 'Bookings continue after business hours',
    },
    {
        number: '04',
        title: 'Restaurant Ordering',
        body: 'Publish a live menu, collect customer orders on WhatsApp, and give the team one place to manage preparation and delivery status.',
        outcome: 'From chat to confirmed order',
    },
]

const slides = [
    {
        className: 'fashion',
        image: '/images/nigerian-fashion-business.webp',
        alt: 'Nigerian fashion business owner managing customer conversations',
        title: 'Sell faster on every channel.',
        label: 'Fashion & retail',
    },
    {
        className: 'restaurant',
        image: '/images/nigerian-restaurant-business.webp',
        alt: 'Nigerian restaurant team preparing customer orders',
        title: 'Keep every order moving.',
        label: 'Restaurants & hospitality',
    },
    {
        className: 'clinic',
        image: '/images/nigerian-clinic-business.webp',
        alt: 'Nigerian clinic professional coordinating appointments',
        title: 'Appointments, without the chase.',
        label: 'Clinics & services',
    },
]

export default function LandingPage() {
    return (
        <main>
            <nav className="site-nav" aria-label="Main navigation">
                <a className="brand" href="#top" aria-label="Nuvrenta home">
                    <span>N</span>
                    Nuvrenta
                </a>
                <div className="nav-links">
                    <a href="#services">Services</a>
                    <a href="#how-it-works">How it works</a>
                    <a className="nav-login" href={`${consoleUrl}/login`}>
                        Sign in
                    </a>
                </div>
            </nav>

            <section className="hero" id="top">
                <div className="hero-copy">
                    <p className="eyebrow">
                        <i /> WhatsApp operations, built for growing businesses
                    </p>
                    <h1>Turn every customer conversation into momentum.</h1>
                    <p className="hero-text">
                        Nuvrenta brings support, sales, bookings, and restaurant orders into one secure workspace—with
                        AI handling the repetitive work and your team staying in control.
                    </p>
                    <div className="hero-actions">
                        <a className="primary-action" href={`${consoleUrl}/login`}>
                            Open the console <span aria-hidden="true">↗</span>
                        </a>
                        <a className="secondary-action" href="#services">
                            Explore services
                        </a>
                    </div>
                    <div className="hero-proof" aria-label="Platform qualities">
                        <span>
                            <i /> One shared inbox
                        </span>
                        <span>
                            <i /> Human handoff
                        </span>
                        <span>
                            <i /> Tenant-secure
                        </span>
                    </div>
                </div>

                <div className="hero-showcase">
                    <div className="showcase-label">
                        <i /> Live business workflows
                    </div>
                    <div className="hero-carousel" aria-label="Businesses Nuvrenta is designed to serve">
                        <input className="carousel-pause-input" id="pause-slides" type="checkbox" />
                        <label className="carousel-pause" htmlFor="pause-slides">
                            <span>Pause</span>
                            <span>Play</span>
                        </label>
                        {slides.map((slide) => (
                            <figure className={`marketing-slide ${slide.className}`} key={slide.label}>
                                <img src={slide.image} alt={slide.alt} width="960" height="640" />
                                <figcaption>
                                    <strong>{slide.title}</strong>
                                    <span>{slide.label}</span>
                                </figcaption>
                            </figure>
                        ))}
                        <div className="carousel-progress" aria-hidden="true">
                            <i />
                            <i />
                            <i />
                        </div>
                    </div>
                    <div className="workflow-card">
                        <span>New WhatsApp message</span>
                        <i aria-hidden="true">→</i>
                        <span>AI resolves or routes</span>
                        <i aria-hidden="true">→</i>
                        <span>Team sees the outcome</span>
                    </div>
                </div>
            </section>

            <section className="audience-strip" aria-label="Business types">
                <span>Built for</span>
                <b>Customer support teams</b>
                <b>Clinics & service businesses</b>
                <b>Restaurants</b>
                <b>Retail & sales teams</b>
            </section>

            <section className="services-section" id="services">
                <header className="section-heading">
                    <p className="eyebrow">One platform, four operational systems</p>
                    <h2>Start with the service your business needs today.</h2>
                    <p>
                        Every module shares the same customer history, messaging channel, team access, and audit trail.
                    </p>
                </header>
                <div className="service-grid">
                    {services.map((service) => (
                        <article className="service-card" key={service.title}>
                            <span>{service.number}</span>
                            <h3>{service.title}</h3>
                            <p>{service.body}</p>
                            <strong>
                                <i /> {service.outcome}
                            </strong>
                        </article>
                    ))}
                </div>
            </section>

            <section className="process-section" id="how-it-works">
                <div className="process-copy">
                    <p className="eyebrow">A practical rollout</p>
                    <h2>Go from first connection to a supervised pilot.</h2>
                    <p>
                        We configure Nuvrenta around your real departments, services, menu, or sales process before
                        automation goes live.
                    </p>
                </div>
                <ol className="process-list">
                    <li>
                        <span>01</span>
                        <div>
                            <b>Connect</b>
                            <p>Link an approved WhatsApp sender and invite your team.</p>
                        </div>
                    </li>
                    <li>
                        <span>02</span>
                        <div>
                            <b>Configure</b>
                            <p>Add the business information Nuvrenta is allowed to use.</p>
                        </div>
                    </li>
                    <li>
                        <span>03</span>
                        <div>
                            <b>Test</b>
                            <p>Run real scenarios with human oversight and clear handoff rules.</p>
                        </div>
                    </li>
                    <li>
                        <span>04</span>
                        <div>
                            <b>Launch</b>
                            <p>Measure outcomes, improve the workflow, and expand when ready.</p>
                        </div>
                    </li>
                </ol>
            </section>

            <section className="closing-cta">
                <p className="eyebrow">Nuvrenta</p>
                <h2>Make WhatsApp easier to operate.</h2>
                <p>Bring one customer workflow and we will help you shape a focused pilot.</p>
                <a className="primary-action" href={`${consoleUrl}/login`}>
                    Open the console ↗
                </a>
            </section>

            <footer className="site-footer">
                <a className="brand" href="#top">
                    <span>N</span>Nuvrenta
                </a>
                <p>WhatsApp-native operations for growing businesses.</p>
                <div>
                    <a href={`${consoleUrl}/privacy`}>Privacy</a>
                    <a href={`${consoleUrl}/terms`}>Terms</a>
                    <a href={`${consoleUrl}/login`}>Console</a>
                </div>
            </footer>
        </main>
    )
}
