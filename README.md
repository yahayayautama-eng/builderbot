# Nuvrenta

Modular AI business platform: a multi-tenant Fastify API, a Next.js workspace UI,
and a background worker, sharing domain modules under `packages/`.

## Layout

| Path                 | What it is                                                    |
| -------------------- | ------------------------------------------------------------- |
| `apps/api`           | Fastify HTTP API, tenant-scoped routes                        |
| `apps/web`           | Next.js workspace UI                                          |
| `apps/worker`        | Queue consumer, conversation orchestrator, scheduled intake   |
| `packages/platform-*` | Shared domain modules (auth, billing, crm, providers, …)      |
| `docs/`              | Architecture, ADRs, and phase guides                          |

## Getting started

```
pnpm install
docker compose -f docker-compose.platform.yml up -d
pnpm --filter @platform/database exec prisma migrate deploy
pnpm --filter @platform/database db:seed
pnpm platform:dev
```

Copy `.env.example` to `.env` first. `packages/platform-config` defines and
validates every supported variable.

## Checks

```
pnpm platform:typecheck
pnpm platform:lint
pnpm platform:test
```

## Documentation

Start at [docs/README.md](docs/README.md). The authoritative specification is
[docs/architecture/master-plan.md](docs/architecture/master-plan.md); repository
rules for contributors and agents are in [AGENTS.md](AGENTS.md).

## Attribution

This repository began as a fork of [BuilderBot](https://github.com/codigoencasa/bot-whatsapp)
(ISC). No BuilderBot code remains in the platform runtime; see `LICENSE.md`.
