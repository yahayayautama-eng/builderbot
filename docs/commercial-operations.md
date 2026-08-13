# Commercial operations

## Neon backup and restore runbook

1. Confirm the affected Neon project and branch before changing anything.
2. Use Neon point-in-time restore or a branch from the last known-good timestamp.
3. Apply Prisma migrations with `pnpm --filter @platform/database db:migrate` only after reviewing the target branch.
4. Run the API health check, billing snapshot check, and tenant-isolation tests against the restored branch.
5. Keep the restored branch until the production branch has been verified; do not delete it during an incident.

Redis is disposable infrastructure. PostgreSQL is the source of truth for organizations, billing, conversations, CRM, receptionist data, and audit logs.

## Security review before production

- Set production `SESSION_SECRET`, `PAYSTACK_SECRET_KEY`, database, Redis, and channel credentials through the hosting secret manager.
- Keep `PAYSTACK_SECRET_KEY` server-side; never expose it to the web app.
- Configure Paystack webhook signing and reject requests with an invalid signature.
- Run the cross-tenant API tests and review audit-log coverage for billing, onboarding, and handoff actions.
- Confirm terms, privacy, data-retention, support, and incident-contact content with the business owner.

## Deployment checklist

- Neon: production branch, pooled `DATABASE_URL`, direct `DIRECT_DATABASE_URL`, migrations applied.
- API: deploy `apps/api`, set `PORT`, `WEB_ORIGIN`, database, Redis, and provider secrets.
- Worker: deploy `apps/worker` with the same database/Redis/provider secrets and no public listener.
- Web: deploy `apps/web` with `NEXT_PUBLIC_API_URL` pointing at the API.
- Register `/webhooks/paystack`, `/webhooks/twilio`, and the active channel webhook at public HTTPS URLs.
- Configure non-zero `BillingPlan.monthlyPriceKobo` and Paystack `providerPlanCode` values before enabling paid checkout.
- Verify `/health`, login, `/billing`, webhook signatures, a test payment, and a cross-tenant denial after deployment.
