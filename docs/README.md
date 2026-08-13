# Nuvrenta documentation

## Reading order

1. Read the repository rules in the root [AGENTS.md](../AGENTS.md).
2. Read the authoritative architecture in [architecture/master-plan.md](architecture/master-plan.md).
3. Read the phase guide for the work being changed:
   - [Phase 1 — Core Platform](phases/phase-1.md)
   - [Phase 2 — Messaging and AI](phases/phase-2.md)
   - [Phase 3 — Helpdesk MVP](phases/phase-3.md)
   - [Phase 4 — AI Receptionist](phases/phase-4.md)
   - [Phase 5 — CRM Foundation](phases/phase-5.md)
   - [Phase 6 — Commercial Hardening](phases/phase-6.md)
4. Read the relevant architecture decision records in [architecture/adr](architecture/adr/0001-record-architecture-decisions.md).
5. Use the operational documents in this directory for release and pre-launch work.

## Documentation map

- `architecture/master-plan.md` — patched architecture and implementation specification.
- `architecture/adr/` — decisions that constrain implementation choices.
- `phases/` — self-contained execution guides with scope, acceptance criteria, and exit conditions.
- `deployment.md` — how the API, worker, and web app are hosted and configured.
- `commercial-operations.md` — commercial and operational notes.
- `pre-launch-qa.md` — pre-launch verification checklist.
- `platform-foundation.md` — foundation implementation notes.

Phase 2 includes the Phase 2.5 Pilot Readiness Gate. It must be satisfied before Phase 3 begins.

## Patch reconciliation notes

- The patch names `MetaCloudMessagingProvider` as the default in one sentence, while its replacement provider block and the current plan identify Twilio as the production provider. The generated plan keeps Twilio as the default because that is the internally consistent provider decision and the active pilot choice.
- The patch says the first sellable release defers Restaurant Commerce, while the roadmap retains Phase 7 and the repository already contains the restaurant pilot. The generated plan preserves both facts: Restaurant Commerce is outside the first sellable release, but remains documented as a later Phase 7 module.
- The patch removes BuilderBot from the platform architecture. The generated architecture document contains no BuilderBot references. The root `AGENTS.md` remains unchanged as requested, including its repository guidance.
