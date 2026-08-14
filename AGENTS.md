# AGENTS.md

Authoritative operating rules for any AI agent working in this repository.
Read this file at the start of every session. The full specification lives at
`docs/architecture/master-plan.md`; the active phase brief lives at
`docs/phases/phase-<N>.md`. Read only the current phase brief, not all of them.

## Non-negotiable rules

1. **Tenant isolation is enforced in code, not by convention.** Every query
   against a tenant-owned table goes through the tenant-scoped Prisma client
   (`packages/database/tenantClient.ts`). Never call the raw client for tenant
   data. Never accept `organizationId` from a request body.
2. **The database is the source of truth.** The LLM never invents prices,
   availability, ticket state, policy, balances, or entitlements. AI does
   language work; application services do business truth.
3. **No vendor SDK calls outside `packages/integrations`.** All external
   providers sit behind the interfaces in `packages/*/providers`.
4. **No secrets in client code.** Anything prefixed `NEXT_PUBLIC_` is public
   forever. Server-only secrets are validated at boot by the env schema.
5. **Every external side effect is idempotent.** Webhooks, payments, message
   sends, ticket creation from external triggers. Use idempotency keys and a
   processed-events table.
6. **Every AI call has a timeout, a retry budget, and a cost ceiling.** No
   unbounded loops. Respect the per-organisation monthly AI spend cap.
7. **Permission checks live on the server.** Hiding a button is not a
   permission check. Capability strings only — never `if (plan === 'premium')`.
8. **Conversational intake is a state machine, not a prompt.** Multi-step
   collection flows (ticket intake, booking) advance through an explicit
   persisted state machine. The AI resolves one slot per step and returns an
   ID from a seeded list — never free text, never the next step. See
   `docs/architecture/master-plan.md` §103.
9. **BuilderBot is not part of the platform runtime.** Provider webhooks
    only verify, deduplicate, and enqueue. The worker's Conversation
    Orchestrator owns routing and calls domain services; outbound messages use
    the `MessagingProvider` abstraction.
11. **WhatsApp window rules are mandatory.** Free-form replies require the
    24-hour service window; outside it, use an approved organization template
    or the documented fallback notification path. See master plan sections
    96–103.

## Definition of done

A change is not done until all of the following are true:

- functional requirement implemented
- tenant scoping enforced and covered by a cross-tenant denial test
- permission checks enforced server-side
- input validated with Zod at the boundary
- unit and integration tests added
- structured logging added with request/correlation ID
- error handling and user-visible error/loading/empty states implemented
- migration included if the schema changed
- documentation updated
- `pnpm lint && pnpm typecheck && pnpm test && pnpm db:validate` all pass

## Working method

For each task: inspect the repo, summarise current state, propose the exact
files to add or change, implement the smallest coherent milestone, run the
full check suite, then commit. Do not batch multiple milestones into one
change. Do not skip tests to move faster. If the spec is ambiguous, prefer
tenant isolation, provider replaceability, and the simplest production-ready
pattern — then record the decision as an ADR in `docs/architecture/adr/`.

## Prohibited

Premature microservices. Premature abstraction. Business logic in React
components. Direct database access from the frontend. Raw SQL without a
stated reason. Hard-coded organisation IDs, plan names, or provider keys.
Duplicated prompt strings — prompts live in `packages/ai/prompts` and are
versioned. Prompts used as an authorisation control.

## Stack

Turborepo + pnpm + TypeScript (strict). Next.js, Tailwind, shadcn/ui, React
Hook Form, Zod, TanStack Query. Node API layer, PostgreSQL + Prisma,
pgvector, Redis + BullMQ. Twilio (production messaging — WhatsApp via Twilio
as Meta BSP, with SMS and voice available on the same abstraction), NVIDIA NIM
(AI), Paystack (payments). Timestamps stored in UTC, displayed in
`Africa/Lagos` unless the organisation overrides it.

## Messaging provider notes

`TwilioMessagingProvider` is the default implementation of
`MessagingProvider`. Twilio is a Business Solution Provider sitting in front
of Meta, so Meta's rules still apply in full — the 24-hour service window and
the template requirement outside it are not relaxed by using Twilio.

- Outbound messages outside the service window resolve to a Twilio Content
  API template referenced by `ContentSid`. The `MessageTemplate` entity stores
  the `ContentSid`, not raw body text. Meta approval status is surfaced
  through Twilio and must be polled, not assumed.
- WhatsApp senders are registered through Twilio's Channels Senders API
  against your own WhatsApp Business Account. Do not build on the shared
  sandbox number beyond local development.
- Webhook signature validation uses Twilio's `X-Twilio-Signature` scheme.
  Validate before any other processing; reject unsigned requests outright.
- Status callbacks are a separate webhook from inbound messages. Both are
  at-least-once — dedup on `MessageSid` via `processed_events`.
- Twilio-specific identifiers (`MessageSid`, `ContentSid`, `whatsapp:+234...`
  address prefixes) stay inside the provider adapter. Domain code sees only
  the neutral types in `packages/messaging`.
