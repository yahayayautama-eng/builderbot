# Phase 5 — CRM Foundation

## Scope

Implement leads, pipelines, stages, deals, tasks, notes, tags, AI lead qualification, shared contact history, and CRM reports.

## Master plan sections

Implement §§13–18, 20, 47–53, 60–65, 91, 96, 98–103. CRM must use the shared contact, conversation, AI safety, tenant, permission, audit, and notification foundations.

## Acceptance criteria

- An inbound WhatsApp lead can be created or matched without duplicate contacts.
- A sales user can move a deal through a tenant-scoped pipeline.
- Tasks, notes, tags, and assignments are permission-checked and audited.
- AI qualification produces structured, safe summaries without inventing facts or exposing sensitive data.
- CRM reports reflect source-of-truth records and respect tenant scope.

## Exit condition

Phase 5 exits when the lead-to-deal workflow is usable end-to-end, duplicate delivery is idempotent, AI summaries pass safety tests, and cross-tenant CRM tests pass.
