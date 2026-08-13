# Deployment

Four deployable units:

| Unit             | Host   | Why                                                             |
| ---------------- | ------ | --------------------------------------------------------------- |
| `apps/api`       | Render | Long-lived HTTP server                                            |
| `apps/worker`    | Render | Long-lived queue consumer with timers; cannot run serverless      |
| `apps/web`       | Vercel | The authenticated console, `noindex`, on its own subdomain        |
| `apps/marketing` | Vercel | The public, indexable landing page, on the apex domain            |

PostgreSQL is Neon. Redis is any managed Redis reachable from Render.

The API and worker use Render's native Node runtime, not Docker. Render builds
from source with pnpm, and `@platform/database`'s build step runs
`prisma generate`, so there is no image to maintain.

## Before the first deploy

Generate the credential encryption key. Store it in the Render env group and
your password manager; if it is lost, every stored channel credential becomes
unrecoverable.

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
```

## Render (API and worker)

`render.yaml` at the repository root is a Blueprint. In Render, choose
**New > Blueprint**, point it at this repository, and it creates both services
plus the `nuvrenta-shared` environment variable group.

Render prompts for every value marked `sync: false`. Both services read from the
same group, so each secret is entered once.

What the blueprint sets:

- Build: `pnpm install --frozen-lockfile && pnpm turbo run build --filter=<service>...`
  The `...` suffix builds the service and its workspace dependencies only.
- Start: `node apps/<service>/dist/index.js`
- API health check: `/health`
- Migrations: `prisma migrate deploy` as the API's `preDeployCommand`, so exactly
  one process applies them.

Node version comes from `.node-version` (22).

**`preDeployCommand` requires a paid instance type.** On the free tier, remove
that line and run migrations manually from a shell before each deploy:

```bash
pnpm --filter @platform/database exec prisma migrate deploy
```

Seed the billing plans and permissions once, against the production database:

```bash
pnpm --filter @platform/database db:seed
```

## Vercel (web)

Import the repository and set:

- **Root Directory**: `apps/web`
- **Framework**: Next.js (detected)
- **Build/Install commands**: leave as detected. Vercel resolves the pnpm
  workspace from the repository root on its own.
- **Environment variable**: `NEXT_PUBLIC_API_BASE_URL` = the Render API URL,
  e.g. `https://nuvrenta-api.onrender.com`. It is baked in at build time, so
  changing it requires a redeploy.

`apps/web` has no workspace dependencies, so nothing else needs building.

## Vercel (marketing)

A second Vercel project from the same repository:

- **Root Directory**: `apps/marketing`
- **Framework**: Next.js (detected)
- **Environment variables**:
  - `NEXT_PUBLIC_SITE_URL` = the marketing site's own URL, e.g.
    `https://nuvrenta.com` — used for canonical links, Open Graph tags, and
    `sitemap.xml`.
  - `NEXT_PUBLIC_CONSOLE_URL` = the `apps/web` URL, e.g.
    `https://app.nuvrenta.com` — the sign-in CTA and legal-page links point
    here.
- **Domain**: point the apex domain here, and `app.<domain>` at `apps/web`.
  Keeping them on separate subdomains is what lets the console stay `noindex`
  while this page is crawlable.

## After deploying

1. Set `WEB_ORIGIN` on Render to the Vercel URL. The API sends it as
   `Access-Control-Allow-Origin`; a mismatch blocks every browser request.
2. Set `PASSWORD_RESET_URL` to `<vercel-url>/reset-password`.
3. Register webhooks at public HTTPS URLs:
   - Twilio: `<api-url>/webhooks/twilio`
   - Meta: `<api-url>/webhooks/meta`, using `META_WEBHOOK_VERIFY_TOKEN` for the
     verification handshake
   - Paystack: `<api-url>/webhooks/paystack`
4. Verify `/health` and `/ready`, a login, and a cross-tenant denial.
5. Confirm `credentialsEncrypted` is true when registering a channel account.

## Observability

Set `SENTRY_DSN` on both Render services to turn on error reporting. Leaving it
unset disables reporting entirely, which is why local and test runs need no
configuration.

Reports carry no request bodies, headers, or user identifiers (`sendDefaultPii`
is off), because tenant messages and channel credentials must never leave the
platform in an error report. Set `RELEASE_VERSION` to group errors by deploy.

What is reported: unhandled API errors, worker background-job failures
(escalation, template sync, reminders), and startup failures in either service.

Still to configure outside the code:

- **Uptime checks** — point any external monitor at `<api-url>/health`. Render's
  own health check restarts an unhealthy instance but does not alert you.
- **Rollback** — Render keeps previous deploys; use **Manual Deploy > previous
  commit**. Note that a rollback does not revert database migrations.

## Rotating CREDENTIALS_ENCRYPTION_KEY

If the key leaks, or on a scheduled rotation, re-encrypt every stored channel
credential without asking tenants to re-enter anything:

```bash
CREDENTIALS_ENCRYPTION_KEY=<new-key> \
OLD_CREDENTIALS_ENCRYPTION_KEY=<current-key> \
DATABASE_URL=<production-database-url> \
pnpm --filter @platform/database db:rotate-credentials-key
```

Run it before updating the running services' env to the new key — anything
written mid-rotation still uses the old key until the script finishes. Once it
completes, set `CREDENTIALS_ENCRYPTION_KEY` to the new value on the API and
worker services and redeploy.

## Known gaps

- Billing plans seed with `monthlyPriceKobo: 0` and no Paystack plan codes, so
  paid checkout is inert until real values are configured.
- The console's `script-src` still needs `'unsafe-inline'` for Next's bootstrap
  scripts; tightening it requires nonce middleware.
