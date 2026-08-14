# Phase 1 — Core Platform

## Scope

Implement the shared platform foundation: authentication, users, organizations, memberships, branches, roles, permissions, entitlements, feature flags, PostgreSQL, Prisma migrations, Redis, audit logs, and the shared UI shell.

## Master plan sections

Implement the requirements in §§2.2, 2.5, 2.6, 3–10, 47–53, 60–64, and 91. The three-layer tenant-isolation decision is recorded in ADR 0005.

## Acceptance criteria

- A user can authenticate and belong to an active organization membership.
- Organization, branch, role, permission, entitlement, and feature-flag checks are server-side.
- Tenant-owned records are scoped mechanically and cross-tenant access returns not-found behavior.
- Prisma migrations apply cleanly to PostgreSQL.
- Audit records exist for security-sensitive mutations.
- Redis connectivity and the shared UI shell work in local development.
- Typecheck, lint, and tests pass.

## Exit condition

Phase 1 exits when a clean local setup can create an organization, add a member, authorize a capability, persist an audited mutation, and prove cross-tenant denial with automated tests.
