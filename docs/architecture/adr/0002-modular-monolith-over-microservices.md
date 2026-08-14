# ADR 0002: Modular monolith over microservices

- Status: Accepted
- Date: 2026-08-12

## Context

The platform has several products but shares identity, tenancy, messaging, AI, billing, audit, and contact data. Early deployment and pilot reliability matter more than independent service scaling.

## Decision

Build a modular monolith with explicit domain boundaries, separate web/API/worker processes, shared packages, and replaceable provider interfaces. Do not begin with microservices.

## Consequences

Cross-domain changes and local development are simpler, transactions can remain strong across shared data, and deployment has fewer moving parts. Module boundaries must be enforced by code ownership and package structure; later extraction remains possible if scale requires it.

## Alternatives considered

Microservices were rejected for the initial phases because they add network failure modes, deployment overhead, and distributed transaction complexity before product boundaries and operational load are proven.
