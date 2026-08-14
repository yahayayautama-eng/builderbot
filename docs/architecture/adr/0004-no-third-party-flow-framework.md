# ADR 0004: No third-party flow framework for conversational intake

- Status: Accepted
- Date: 2026-08-12

## Context

Helpdesk intake requires deterministic department, category, description, confirmation, expiry, and handoff behavior. A second flow runtime would compete with the Conversation Orchestrator and domain services for ownership.

## Decision

Implement intake as a persisted state machine. The state machine owns sequence and transitions; AI resolves one slot per step into seeded IDs or validated description text. The worker orchestrator calls the domain service when intake completes.

## Consequences

Transitions are testable without an AI provider, partial intake survives handoff, and duplicate delivery can be made idempotent. The platform must maintain intake persistence, expiry, slot-attempt limits, and explicit prompts rather than relying on framework-managed flow state.

## Alternatives considered

A third-party flow framework was rejected because it duplicates orchestration, obscures ownership, and makes tenant isolation and deterministic testing harder.
