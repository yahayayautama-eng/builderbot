# Phase 6 — Commercial Hardening

## Scope

Implement subscriptions, Paystack billing, usage quotas, plan entitlements, onboarding, trial management, backup runbooks, security review, legal pages, and production deployment.

## Master plan sections

Implement §§6, 9–10, 48, 53–55, 60–64, 68, 75, 78–85, 91, 101, and 102. Paystack realities, grace periods, manual invoice support, integer kobo pricing, dunning, and reconciliation are defined in §102.

## Acceptance criteria

- Subscription state changes are webhook-idempotent, audited, and reconcileable.
- Entitlements and feature flags remain separate; capability checks resolve entitlement before flag.
- Usage quotas and AI spend ceilings are enforced per organization.
- Onboarding, trials, grace periods, downgrade behavior, backup recovery, security review, and legal pages are documented.
- Production deployment has health checks, observability, rate limits, secrets management, and rollback procedures.

Live Paystack prices, plan codes, and credentials remain operationally deferred until a prospective subscriber requires activation; the architecture and test boundaries must still be ready.

Current implementation: API routes, conversational workers, Helpdesk SLA escalation, and Receptionist reminders enforce organization entitlements before feature flags. Cross-tenant denial is covered by automated tests.

## Exit condition

Phase 6 exits when a production-like organization can subscribe, use entitled capabilities, survive payment failure and webhook replay, and be operated through documented deployment, backup, security, and support runbooks.
