# Master Plan — Audit Patch

Revised and new sections for `docs/architecture/master-plan.md`.
Apply each block into the numbered section it names. New sections are numbered
96 onward so existing cross-references stay intact.

---

## REPLACE — Document purpose, scope paragraph

The current text says "The first implementation must include: Core Platform,
AI Receptionist, AI CRM Foundation, Enterprise/Government Helpdesk", which
contradicts the phased roadmap in §69–§77 where Receptionist is Phase 4 and
CRM is Phase 5. Replace with:

> **First sellable release scope:** Core Platform, Messaging, AI, and the
> Enterprise/Government Helpdesk module. Nothing else. AI Receptionist and
> CRM are architected for from day one — shared contact model, shared inbox,
> shared entitlements — but no Receptionist or CRM routes, models, or UI are
> built until the Helpdesk pilot has passed its acceptance tests in a real
> deployment with real users.
>
> Restaurant Commerce remains deferred.

---

## REPLACE — §2.3 Provider Abstraction, initial providers block

```text
MessagingProvider  -> Twilio (WhatsApp / SMS / voice)   (production)
                   -> Twilio WhatsApp sandbox           (local development only)
AIProvider         -> NVIDIA NIM
PaymentProvider    -> Paystack
Database           -> PostgreSQL / Supabase
Vector Search      -> pgvector
Queue              -> Redis + BullMQ
```

**Rationale for the change.** Whapi.Cloud drives an unofficial WhatsApp Web
session. Numbers are banned without notice, there is no commercial SLA, and it
cannot be named as a lawful data processor in a privacy notice for a
government or enterprise customer. Twilio is an official Meta Business
Solution Provider with a contractual SLA, a named processor position, and SMS
and voice on the same account — which gives the Helpdesk a real fallback
channel when the WhatsApp service window is closed.

Note that Twilio sits *in front of* Meta rather than replacing it. Meta's
24-hour service window and template-approval requirements apply in full
(§96). Twilio changes the mechanics, not the rules.

`MetaCloudMessagingProvider` is the default implementation. The provider
interface is unchanged, so this is a configuration decision, not an
architectural one.

---

## REPLACE — §12 BuilderBot Integration

Remove BuilderBot entirely. Replace the section with:

> ## 12. Inbound Message Pipeline
>
> There is no third-party flow framework. The pipeline is:
>
> ```text
> Provider webhook
>     -> signature verification
>     -> idempotency check (provider message ID)
>     -> enqueue (BullMQ, key = conversationId)
>     -> Conversation Orchestrator
>     -> domain service (HelpdeskService / BookingService / CRMService)
>     -> outbound message via MessagingProvider
> ```
>
> The webhook handler does verification, dedup, and enqueue only, then returns
> 200 within 200ms. All work happens in the worker.
>
> **Rationale.** The spec already defines a Conversation Orchestrator, an AI
> Router, a tool-calling layer, and BullMQ workers. BuilderBot is a second
> flow runtime layered on top of those, and §12 previously spent a page
> warning against putting logic inside it. Removing it removes a dependency
> from the critical path and eliminates a whole class of "which layer owns
> this?" ambiguity that an AI implementer will resolve badly.

Also remove BuilderBot from §5 (Backend Stack), §71 (Phase 2), and both
mermaid diagrams in §5 and §78.

---

## REPLACE — §2.5 Multi-Tenant by Design

> Every tenant-owned table carries `organization_id`. Where branches are
> relevant, also `branch_id`.
>
> **Enforcement is mechanical, not conventional.** Implement all three layers:
>
> **Layer 1 — tenant context.** An AsyncLocalStorage-backed `TenantContext`
> is populated by middleware from the authenticated session, after validating
> that the user holds an active membership in that organisation. The
> organisation ID is never read from a request body, query string, or header.
>
> **Layer 2 — scoped Prisma client.** `packages/database` exports a Prisma
> client extension that injects `organizationId` from `TenantContext` into
> the `where` clause of every `findMany`, `findFirst`, `update`, `updateMany`,
> `delete`, and `deleteMany` on tenant-owned models, and into `data` on every
> `create`. Application code imports only this client. The raw client is
> exported under a name that is lint-banned outside `packages/database` and
> migration scripts.
>
> **Layer 3 — composite foreign keys.** Child tables reference parents on
> `(id, organization_id)`, not `id` alone. A ticket comment cannot reference a
> ticket in another organisation even if application logic is bypassed. This
> is the layer that survives a bug in layers 1 and 2.
>
> Postgres row-level security may be added later as a fourth layer for the
> Government Edition. It is not required for the pilot.
>
> **Mandatory test.** Every tenant-owned model ships with a test asserting
> that a member of org A receives a not-found — never a permission error, which
> leaks existence — when acting on a record belonging to org B.

---

## NEW — §96. WhatsApp Messaging Windows and Templates

This section is required before any outbound notification feature is built.

Meta's Cloud API permits free-form replies only within 24 hours of the
contact's most recent inbound message. Outside that window, only
pre-approved template messages may be sent.

Nearly every notification in this specification falls outside the window:
SLA-at-risk alerts, escalation notices, ticket closure confirmations,
appointment reminders, payment confirmations, and lead follow-ups.

Entities:

```text
MessageTemplate
├── id
├── organization_id
├── content_sid            (Twilio Content API template reference)
├── friendly_name
├── language
├── category            (UTILITY | AUTHENTICATION | MARKETING)
├── body_variables      (ordered variable schema)
├── status              (DRAFT | SUBMITTED | APPROVED | REJECTED | PAUSED)
├── rejection_reason
└── version
```

Required behaviour:

- `Conversation` stores `last_inbound_at`. The messaging service derives
  `isWithinServiceWindow` from it before every send.
- Inside the window: free-form send permitted.
- Outside the window: the send **must** resolve to an approved
  `MessageTemplate` for that organisation and language. If none exists, the
  send fails loudly to the queue's dead-letter with a distinct error code —
  it does not silently drop, and it does not fall back to free-form.
- Template submission and approval status sync is an admin screen plus a
  polling job. Approval takes hours to days; the pilot cannot discover this
  the week before launch.
- Seed the pilot templates during Phase 3: ticket created, ticket assigned,
  agent replied, SLA breach notice, ticket resolved, satisfaction request.
- Marketing-category templates are out of scope for Helpdesk. Do not build
  broadcast capability into the pilot.

Fallback channel: if the window is closed and no template applies, notify by
email and surface an in-app notification instead. Never lose the notification.

---

## NEW — §97. Requester Identity Binding

A WhatsApp phone number is an unverified identifier. Without a binding step,
anyone who knows a colleague's number can open, read, and comment on tickets
as that person. This is disqualifying for a government deployment.

Enrollment flow:

```mermaid
flowchart TD
    A[Employee messages helpdesk number]
    B{Contact bound to a User?}
    C[Serve ticket flow]
    D[Request staff identifier]
    E[Look up directory entry]
    F[Send OTP to work email]
    G{OTP valid?}
    H[Bind Contact to User, log to audit]
    I[Deny and log attempt]

    A --> B
    B -->|Yes| C
    B -->|No| D
    D --> E
    E --> F
    F --> G
    G -->|Yes| H
    G -->|No| I
    H --> C
```

Rules:

- Unbound contacts may create a general enquiry ticket but may not read
  ticket history, view another requester's tickets, or trigger any account
  action.
- The binding is stored on `contacts` as `verified_user_id`,
  `verified_at`, `verification_method`, and is immutable from the normal UI.
- Re-binding a number to a different user requires an admin action and writes
  an audit entry.
- OTP delivery goes to the organisation-controlled email or Entra ID account,
  never to the WhatsApp number itself — otherwise the check is circular.
- Directory source for the pilot is a seeded staff table; the Entra ID
  adapter replaces it later without changing the flow.

---

## NEW — §98. AI Safety Envelope

Three controls sit between the orchestrator and the AI provider. All three
are middleware in `packages/ai`, not per-caller responsibilities.

**Redaction.** Before any payload leaves for NVIDIA NIM, a redaction pass
strips or tokenises: account numbers, staff identifiers, national
identification numbers, full email addresses of third parties, attachment
contents not sourced from the approved knowledge base, and any field marked
`sensitive` in the schema. Redaction is on by default and can only be relaxed
per organisation by an explicit configuration flag with an audit entry.

**Spend ceiling.** Every organisation has `ai_monthly_cap_ngn`. The AI gateway
checks accumulated spend before each call. At 80% it raises a notification; at
100% it stops making calls and routes all conversations to human handoff with
a clear in-product banner. There is no soft-fail that silently degrades answer
quality. Usage is recorded per call: model, input tokens, output tokens,
latency, cost, organisation, conversation, and outcome.

**Loop and timeout budget.** Each orchestrator run has a hard ceiling: maximum
tool-call iterations, maximum wall-clock duration, and maximum retries per
provider call. Exceeding any ceiling terminates the run, hands off to a human,
and logs the reason. An AI run may never trigger another AI run recursively.

---

## NEW — §99. Concurrency, Ordering, and Numbering

**Per-conversation serialisation.** Two inbound messages arriving within a
second must not produce two independent AI replies. BullMQ jobs for a
conversation use the conversation ID as a group key so they process
sequentially. Where the queue cannot guarantee this, take a Postgres advisory
lock on the conversation ID for the duration of the run.

**Ticket numbering.** `ICT-2026-000342` is a display identifier only; the
primary key is a UUID. Never derive the sequential part from `count()` or
`max()` — it collides under concurrent creation. Use a counter table keyed by
`(organization_id, department_code, year)` updated inside the same transaction
as the ticket insert via `UPDATE ... RETURNING`, or a dedicated Postgres
sequence per key. Add a unique constraint on
`(organization_id, ticket_number)` so a collision is a failed insert rather
than a duplicate.

**Outbound message ordering.** Outbound sends for one conversation use the
same group key so replies arrive in the order they were composed.

**Webhook dedup.** A `processed_events` table keyed on
`(provider, provider_event_id)` with a unique constraint. Insert first; a
constraint violation means already processed, so acknowledge and stop.

---

## NEW — §100. Business Calendar

SLA policies reference `business_hours_only`, which is meaningless without a
calendar. Required before the SLA engine.

```text
BusinessCalendar
├── id
├── organization_id
├── name
├── timezone              (default Africa/Lagos)
├── working_days          (per-day open/close times)
└── is_default

Holiday
├── id
├── calendar_id
├── date
├── name
└── recurring             (false for moveable feasts)
```

Nigerian public holidays include moveable Islamic dates that are announced
rather than computed, so holidays are an editable table with an admin screen,
never a hard-coded list. Seed the current year during setup and prompt the
administrator to confirm each year.

All SLA arithmetic — first response due, resolution due, escalation
thresholds — runs through a single `BusinessTimeService` that takes a start
instant, a duration in business minutes, and a calendar, and returns the due
instant. No other code performs SLA date maths.

**SLA timer implementation.** Use BullMQ delayed jobs scheduled at the
computed due instant, not a cron job polling every ticket. Reschedule the job
when priority, calendar, or SLA policy changes. Cancel it on first response or
resolution. A nightly reconciliation job catches drift from missed or
mis-scheduled timers.

---

## NEW — §101. Entitlements versus Feature Flags

These are separate concepts and must not be merged.

**Entitlement** — what the organisation has purchased or been granted. Derived
from the active subscription plus manual grants. Changes only through billing
events or an audited admin action. Answers "is this organisation allowed to
use Helpdesk SLA management?"

**Feature flag** — what is switched on for rollout, testing, or incident
response. Changes freely, independent of billing. Answers "is the new ticket
merge UI enabled for this organisation today?"

Resolution order for any capability check: entitlement first, then flag. A
flag can never grant a capability the organisation is not entitled to; it can
only withhold one. A single `can(capability)` helper encapsulates both — call
sites never read plans, subscriptions, or flags directly.

---

## NEW — §102. Billing Realities on Paystack

Paystack subscription behaviour differs from Stripe in ways that will
otherwise surface as silent revenue loss.

- Card-authorisation-based subscriptions can fail without automatic retry
  logic comparable to Stripe's Smart Retries. Implement your own dunning:
  retry schedule, notification sequence, grace period, then downgrade.
- Model a `grace_period_ends_at` on the subscription. During grace, the
  organisation keeps read access and loses write access to paid modules
  rather than being locked out entirely — locked-out customers churn and
  never return.
- Bank transfer and USSD are common in the Nigerian market and are not
  subscriptions. Support a manual invoice path where an admin marks payment
  received and the entitlement extends by one period, fully audited.
- Prices are stored in kobo as integers. Never floats. Display currency is a
  per-organisation setting; the pilot is NGN.
- Reconcile Paystack webhooks against a nightly transaction pull. Webhooks are
  delivered at-least-once and occasionally not at all.

---

## AMEND — §26 Ticket Model

Add these fields, and add the missing tables they reference:

```text
Ticket (additional fields)
├── is_confidential          (restricts visibility to assignee + managers)
├── reopened_count
├── source_message_id
├── resolution_summary
├── resolution_code
├── requester_verified       (see §97)
└── first_response_paused_ms (time spent in WAITING_REQUESTER)
```

Missing tables referenced elsewhere in the spec but never defined:

```text
teams
team_members
ticket_attachments
message_templates
processed_events
business_calendars
holidays
ai_usage_records
```

`teams` is referenced by `assigned_team_id` in the original ticket model but
never defined. `ticket_attachments` is implied by the file-validation
requirement in §61 but never modelled.

---

## AMEND — §91 Definition of Done

Add:

- a cross-tenant denial test exists for any new tenant-owned model
- any new outbound notification path has a template defined or an explicit
  in-window justification (§96)
- any new AI call path passes through the safety envelope (§98)
- any new external side effect is idempotent (§60)

---

## AMEND — §69–§77 Roadmap sequencing

Insert between Phase 2 and Phase 3:

> **Phase 2.5 — Pilot Readiness Gate.** Before Helpdesk implementation begins:
> Meta Business verification submitted, WhatsApp Business Account created,
> pilot number provisioned, initial templates submitted for approval, and
> written internal authorisation obtained for the pilot. Template approval and
> business verification both have multi-day external latency and neither can
> be compressed by working harder. Starting them late is the single most
> likely cause of a slipped pilot date.

Move **super admin, observability, and rate limiting** from Phase 6 into
Phase 3. You cannot operate a pilot without the ability to see queue health,
failed webhooks, and provider errors, and you will not add them under
pressure once the pilot is live.

---

## NEW — §103. Conversational Ticket Intake

This replaces what a third-party flow framework would have provided. It is the
mechanism behind the pilot scenarios in §86–§88.

Ticket intake over WhatsApp is **slot filling**, not open conversation. The
conversation has a target shape — department, category, description — and the
system gathers fields until it is complete. Two components, and the split is
the whole point.

### 103.1 The state machine owns sequence

Sequence is deterministic and persisted. The AI never decides what happens
next; the `step` field decides.

```ts
type IntakeStep =
  | 'DEPARTMENT'
  | 'CATEGORY'
  | 'DESCRIPTION'
  | 'CONFIRM'
  | 'DONE'
  | 'HANDOFF';

type TicketIntake = {
  id: string;
  organizationId: string;
  conversationId: string;
  step: IntakeStep;
  departmentId?: string;
  categoryId?: string;
  description?: string;
  slotAttempts: Record<string, number>;
  startedAt: Date;
  lastActivityAt: Date;
  expiresAt: Date;
};
```

Stored in its own table, `ticket_intakes` — not in conversation metadata.
Abandoned intakes must expire, and per-step drop-off is the first real product
metric of the pilot.

Each inbound message advances the machine by at most one step. Transitions are
pure functions and are unit-tested without any AI provider present.

### 103.2 The AI resolves one slot per step

Per step, the AI has exactly one job: turn a messy human reply into a valid
value drawn from seeded data.

```ts
interface SlotResolver<T> {
  resolve(input: string, context: IntakeContext): Promise<{
    value: T | null;
    confidence: number;
    clarification?: string;
  }>;
}
```

The department resolver receives the organisation's seeded department list and
returns a `departmentId` from it. It never returns a department name, and it
never invents a department. Same for category. This is §2.2 holding at the
intake layer: the database owns what exists, the AI only classifies into it.

The description slot is the exception — free text is the value — but it is
still validated for minimum length and stripped of anything the redaction
pass in §98 flags.

### 103.3 Pre-filling from the opening message

An opening message of "the printer on the 3rd floor is jamming" should not
trigger three round trips. On first contact, run department and category
resolution against the initial message and pre-fill any slot resolved above
the high-confidence threshold, then jump the machine to the first unfilled
step.

This is the main practical advantage over a rigid flow framework, which would
walk every step regardless of what it already knew.

### 103.4 Confirmation and correction

At `CONFIRM`, render the collected slots as a summary and await a reply. The
confirmation resolver returns:

```ts
{ confirmed: boolean; correctionTarget?: 'DEPARTMENT' | 'CATEGORY' | 'DESCRIPTION' }
```

On rejection, jump to the step being corrected rather than restarting intake.
"No, it's actually a printer problem" returns `correctionTarget: 'CATEGORY'`
and re-enters that step with the original text as input.

### 103.5 Escalation on uncertainty

Escalate to `HANDOFF` when any of these hold:

- a slot resolves below the confidence threshold twice in a row
- total attempts on any single slot exceed three
- the requester explicitly asks for a person
- the message classifies as a security incident (§85) — intake is abandoned
  immediately and the security path takes over
- the AI safety envelope terminates the run (§98)

On handoff, the partial intake state is attached to the conversation so the
agent sees what was already collected. Never discard it and never make the
requester repeat themselves.

### 103.6 Completion

At `DONE`, call `HelpdeskService.createTicket()` with the collected slots.
Ticket creation is unchanged from the web path — same validation, same
numbering (§99), same SLA application, same audit entries. Intake is an input
method, not a second creation path.

The ticket number returns to the requester in the same worker run.

### 103.7 File layout

```text
services/helpdesk/intake/
├── stateMachine.ts          transitions, no AI, fully unit-tested
├── intake.service.ts        orchestrator entry point
├── slots/
│   ├── department.ts
│   ├── category.ts
│   ├── description.ts
│   └── confirmation.ts
└── prompts/                 versioned per §83
```

The Conversation Orchestrator routes an inbound message to
`intake.service.ts` when an active `TicketIntake` exists for that
conversation, and to normal intent detection when one does not.

### 103.8 Required tests

- every transition, including all correction paths, without an AI provider
- low-confidence resolution escalates to handoff after the second failure
- pre-fill from a rich opening message skips the corresponding steps
- an expired intake does not resume; a new message starts fresh
- intake in org A is invisible to org B
- a completed intake produces exactly one ticket under duplicate delivery of
  the same inbound message
