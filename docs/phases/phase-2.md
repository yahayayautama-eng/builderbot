# Phase 2 — Messaging and AI

## Scope

Implement the replaceable messaging provider abstraction, Twilio integration, inbound webhook verification and deduplication, conversations, AI provider abstraction, NVIDIA NIM routing, the worker pipeline, shared inbox, and human handoff. The webhook only verifies, deduplicates, enqueues, and returns quickly; workers own orchestration and domain work.

## Master plan sections

Implement §§2.3, 11–17, 58–63, 65, 80–85, 91, 96–99, and 103. The roadmap sequencing is defined in §69–§71. The provider decision is recorded in ADR 0003 and the intake decision in ADR 0004.

## Acceptance criteria

- A Twilio WhatsApp webhook is verified, deduplicated, and queued.
- A conversation and inbound message are persisted under the correct organization.
- The worker can route a message through the orchestrator and AI router.
- Outbound messages use the messaging abstraction and respect WhatsApp service-window/template rules.
- Human handoff pauses automation and permits an authorized manual reply.
- Per-conversation ordering, idempotency, rate limits, observability, and AI safety limits are tested.

## Phase 2.5 — Pilot Readiness Gate

Before Phase 3 starts, complete the external prerequisites from §71.5: submit Meta Business verification, create the WhatsApp Business Account, provision the pilot number, submit initial templates for approval, and obtain written internal pilot authorization.

## Exit condition

Phase 2 exits when the local Twilio sandbox path and the worker pipeline are proven end-to-end, and Phase 2.5 exits only when the external pilot prerequisites are documented as submitted or complete.
