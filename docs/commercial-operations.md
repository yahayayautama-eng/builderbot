# Commercial operations

## Backup and restore runbook

Production runs Railway Postgres on an attached volume. Railway does not take logical
backups for you on this plan, so nothing exists unless the steps below are run. There is
no point-in-time restore to fall back on.

Redis is disposable infrastructure. PostgreSQL is the source of truth for organizations,
billing, conversations, CRM, receptionist data, and audit logs.

### Take a backup

The database is only reachable on Railway's private network, so a proxy is needed from an
operator machine. Delete it as soon as the dump finishes; it exposes Postgres publicly
while it exists.

```bash
railway tcp-proxy create --service Postgres --port 5432
```

Use the printed `host:port` in `DATABASE_URL`, then dump. The script runs `pg_dump` in a
container, so no local PostgreSQL client is needed:

```bash
DATABASE_URL="postgresql://postgres:<password>@<proxy-host>:<proxy-port>/railway" node scripts/backup-database.js
```

Then close the proxy and confirm it is gone:

```bash
railway tcp-proxy delete --service Postgres --yes <proxy-id>
```

Backups land in `backups/`, which is gitignored. Move them somewhere durable and
off-machine; a dump sitting on the same laptop is not a backup.

### Restore

Restore into a scratch database first and verify there. `RESTORE_URL` is deliberately a
different variable from `DATABASE_URL` so an exported production URL cannot become the
target by accident.

```bash
RESTORE_URL="postgresql://..." RESTORE_CONFIRM=yes node scripts/restore-database.js backups/<file>.dump
```

After any restore: apply migrations with `pnpm --filter @platform/database db:migrate`,
then verify `/health`, a login, a billing snapshot, and a cross-tenant denial before
sending traffic to it.

### Known gap

This is manual. There is no scheduled backup, so recovery point objective is "whenever
someone last ran the command". Automating it needs a scheduled Railway service plus
off-site object storage, which is not set up.

## Security review before production

- Set production `SESSION_SECRET`, `PAYSTACK_SECRET_KEY`, database, Redis, and channel credentials through the hosting secret manager.
- Keep `PAYSTACK_SECRET_KEY` server-side; never expose it to the web app.
- Configure Paystack webhook signing and reject requests with an invalid signature.
- Run the cross-tenant API tests and review audit-log coverage for billing, onboarding, and handoff actions.
- Confirm terms, privacy, data-retention, support, and incident-contact content with the business owner.

## Deployment checklist

- Database: production `DATABASE_URL` set from the managed Postgres service, migrations applied.
- Leave `PLATFORM_BOOTSTRAP_TOKEN` unset in production. It opens direct user provisioning at `POST /api/v1/users`; set it only for the duration of a bootstrap, then remove it.
- Set `SENTRY_DSN`, or accept that no error is recorded anywhere. The API and worker warn at boot when it is missing in production.
- API: deploy `apps/api`, set `PORT`, `WEB_ORIGIN`, database, Redis, and provider secrets.
- Worker: deploy `apps/worker` with the same database/Redis/provider secrets and no public listener.
- Web: deploy `apps/web` with `NEXT_PUBLIC_API_URL` pointing at the API.
- Register `/webhooks/paystack`, `/webhooks/twilio`, and the active channel webhook at public HTTPS URLs.
- Configure non-zero `BillingPlan.monthlyPriceKobo` and Paystack `providerPlanCode` values before enabling paid checkout.
- Verify `/health`, login, `/billing`, webhook signatures, a test payment, and a cross-tenant denial after deployment.
