# Platform foundation

Phase 0 and Phase 1 add a small platform monorepo layer beside the existing BuilderBot packages:

- `apps/web`: Next.js workspace shell.
- `apps/api`: Fastify REST API with tenant context enforcement.
- `apps/worker`: BullMQ consumer for inbound message reply jobs.
- `packages/platform-database`: Prisma client, schema, migration, and seed.
- `packages/platform-auth`: server-side password hashing helpers.
- `packages/platform-redis`: Redis-backed auth rate limiting.
- `packages/platform-permissions`: tenant and permission guards.
- `packages/platform-config`: validated server environment.
- `packages/platform-shared-types`: shared role and capability types.
- `packages/platform-ui`: accessible shared workspace shell.

## Local startup

```bash
cp .env.example .env
docker compose -f docker-compose.platform.yml up -d
pnpm install
pnpm --filter @platform/database exec prisma generate
pnpm --filter @platform/database exec prisma migrate deploy
pnpm platform:dev
```

For Neon, set `DATABASE_URL` in `.env` to the Nuvrenta connection string and
run the Prisma migration command above. Docker PostgreSQL is not required;
Docker is only needed for the local Redis service unless `REDIS_URL` points to
a hosted Redis instance.

The web app runs on `http://localhost:3000`, and the API health endpoint is
`http://localhost:4000/health`. Authenticate through the email/password routes;
the API sets an HttpOnly session cookie and accepts the same token as a Bearer
token. The login screen also supports password-reset requests; configure
`SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`, and
`EMAIL_FROM` before using reset email delivery outside tests. Tenant routes require that session plus `x-organization-id`; the
tenant middleware verifies membership and role permissions in PostgreSQL.

The `x-user-id` header is accepted only by isolated middleware tests. To run the
optional PostgreSQL tenant-isolation test against the local services:

```bash
RUN_PLATFORM_DB_TESTS=1 DATABASE_URL=postgresql://platform:platform@localhost:5432/platform?schema=public pnpm --filter @platform/database test
```

Phase 2 runtime slice is now included: shared messaging/AI contracts, Whapi and
NVIDIA NIM adapters, idempotent `POST /webhooks/whapi` persistence, BullMQ
enqueueing, and the worker pipeline that generates then sends replies. Live
provider calls require `WHAPI_TOKEN` and `NVIDIA_NIM_API_KEY`; test providers
cover the pipeline without those keys. The tenant-scoped conversation API,
shared inbox, and handoff controls are available at `/inbox`. AI generation and
outbound delivery are separate retryable jobs, and received, AI, sent, failed,
and handoff events are recorded in `AuditLog`. The worker now exposes a
BuilderBot orchestration bridge; configure a BuilderBot runtime to use flow
replies before the NVIDIA fallback.
