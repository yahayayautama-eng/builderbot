# ADR 0005: Three-layer tenant isolation

- Status: Accepted
- Date: 2026-08-12

## Context

Every product is multi-tenant and handles conversations, tickets, contacts, billing, and audit data. A single missed application filter could expose another organization’s records.

## Decision

Enforce tenant isolation in three layers:

1. Tenant context middleware derives and validates the organization from the authenticated session and active membership.
2. A scoped Prisma client injects organization scope into reads, updates, deletes, and creates; raw access is restricted to database and migration code.
3. Composite foreign keys include organization identity so child records cannot cross tenant boundaries even when application logic is bypassed.

Add a not-found cross-tenant denial test for every tenant-owned model. PostgreSQL row-level security may be added later for the Government Edition but is not required for the pilot.

## Consequences

Tenant safety becomes mechanical and defense-in-depth. Database modeling and migrations are more deliberate, scoped-client debugging requires care, and every new tenant-owned model needs constraints and a denial test.

## Alternatives considered

Application-only filtering was rejected because it fails open when a caller forgets a predicate. Row-level security alone was deferred because it adds operational complexity before the pilot and does not replace correct application authorization.
