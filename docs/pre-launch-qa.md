# BuilderBot pre-launch QA checklist

## Performance and Core Web Vitals

- [ ] Test on a mid-range Android device over 4G, not only desktop Wi-Fi.
- [ ] Meet LCP <= 2.5s, INP <= 200ms, and CLS <= 0.1 at the 75th percentile.
- [ ] Keep the first visible carousel image eager/preloaded; lazy-load later slides.
- [ ] Serve carousel images as 960px WebP/AVIF variants with width and height attributes.
- [ ] Avoid continuous JavaScript animation loops; use short transform/opacity transitions only.
- [ ] Respect `prefers-reduced-motion` and pause automatic work in background tabs.
- [ ] Audit with Lighthouse mobile and Chrome Performance; check long tasks, layout shifts, and image bytes.
- [ ] Remove unused third-party scripts and defer all non-critical analytics/chat widgets.

## Accessibility

- [ ] Test keyboard-only navigation: focus is visible, logical, and never trapped.
- [ ] Verify all icon-only buttons have useful `aria-label` text.
- [ ] Verify colour is not the only way statuses, errors, or selection are communicated.
- [ ] Check text and controls meet WCAG AA contrast; test at 200% zoom.
- [ ] Test the carousel with reduced motion enabled and with a screen reader.
- [ ] Keep alt text descriptive; use empty alt text only for decorative images.
- [ ] Test mobile touch targets at 44x44 CSS pixels or larger.

## Responsive and resilience

- [ ] Test 320px, 375px, 768px, 1024px, and 1440px widths in portrait and landscape.
- [ ] Confirm the dashboard works when images, fonts, or JavaScript are slow or unavailable.
- [ ] Confirm empty, loading, error, and long-text states do not break layouts.
- [ ] Test current Chrome, Edge, Firefox, and Safari on a real mobile device.

## SEO and structured data

- [ ] Keep the authenticated console `noindex`; it is not a public search landing page.
- [ ] Create a separate public BuilderBot landing page with one descriptive title, meta description, canonical URL, Open Graph image, and sitemap entry.
- [ ] Add valid `SoftwareApplication` or `Organization` JSON-LD only to that public page; validate it with Google Rich Results Test.
- [ ] Use real server-rendered headings and meaningful links on public pages.

## Caching and deployment

- [ ] Deploy through a CDN with HTTPS, HTTP/2 or HTTP/3, and Brotli compression.
- [ ] Cache fingerprinted images, scripts, fonts, and CSS for one year with `immutable`.
- [ ] Serve HTML with a short cache lifetime and revalidation (`no-cache` or `max-age=0, must-revalidate`).
- [ ] Set security headers: CSP, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, and clickjacking protection.
- [ ] Serve local assets from the same origin; do not ship a production dashboard that depends on arbitrary external image URLs.
- [ ] Replace the Design Component runtime with a compiled production app before public launch; runtime compilation is a prototype convenience, not a performance baseline.

## Release gate

- [ ] Zero console errors, failed network requests, or accessibility-critical findings.
- [ ] Lighthouse mobile scores are recorded and regressions are blocked in CI.
- [ ] Error monitoring, uptime checks, and a rollback path are live.
- [ ] Privacy policy, terms, consent requirements, and support contact are available where applicable.
