# Phase 3 — Helpdesk MVP

## Scope

Build the first serious operational pilot: departments, categories, tickets, safe ticket numbering, assignments, comments, status history, priorities, SLA timing, escalation, knowledge base, RAG, dashboard, reports, requester notifications, agent conversation integration, audit logging, super-admin operations, queue/provider observability, and rate limiting.

## Master plan sections

Implement §§18, 21–41, 61–67, 85–91, 96–100, and 103. Phase 3 depends on the Phase 2.5 gate in §71.5. Use the pilot scenarios and acceptance tests in §§66–67 and 86–90.

## Acceptance criteria

- A verified requester can create, inspect, update, and resolve a ticket through WhatsApp and the web helpdesk.
- Departments, categories, assignments, comments, status history, priorities, SLA timers, and escalation work from tenant-scoped data.
- RAG answers cite approved knowledge and fall back safely when confidence is insufficient.
- Confidential tickets and requester identity binding enforce visibility rules.
- Notifications use approved templates outside the service window or use the documented email/in-app fallback.
- Queue health, webhook failures, provider errors, audit events, rate limits, and super-admin operations are observable.
- All Helpdesk Pilot Acceptance Tests pass.

## Exit condition

Phase 3 exits after a real pilot deployment passes the acceptance suite with no unresolved tenant-isolation, notification, SLA, or handoff defects.
