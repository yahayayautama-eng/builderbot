# Modular AI Business Automation Platform
## Codex Master Implementation Specification

**Document purpose:**  
This file is the master implementation plan for building a production-ready, multi-tenant, modular AI business automation platform. The platform must support multiple independently marketable products while sharing one common technical core.

The system must be designed so that each commercial service can:
- operate as a standalone product,
- have its own branding, pricing, landing page, and onboarding,
- be enabled or disabled independently per customer,
- share common infrastructure, data models, messaging, AI, authentication, billing, analytics, and integrations,
- be combined into a larger unified suite for customers who subscribe to multiple services.

**First sellable release scope:** Core Platform, Messaging, AI, and the
Enterprise/Government Helpdesk module. Nothing else. AI Receptionist and CRM
are architected for from day one—shared contact model, shared inbox, and
shared entitlements—but no Receptionist or CRM routes, models, or UI are built
until the Helpdesk pilot has passed its acceptance tests in a real deployment
with real users.

Restaurant Commerce remains deferred.

---

# 1. Product Vision

Build one reusable platform that powers several products.

```mermaid
flowchart TD
    CORE[Core Platform]
    CORE --> REC[AI Receptionist]
    CORE --> CRM[AI CRM]
    CORE --> FOOD[Restaurant Commerce]
    CORE --> DESK[Enterprise / Government Helpdesk]
```

Externally, these may be marketed as separate products.

Example:

```text
Parent Platform
│
├── AI Receptionist
├── AI Sales CRM
├── Restaurant AI
├── Enterprise Helpdesk
```

The customer must not need to know that they share one codebase.

---

# 2. Core Engineering Principles

Codex must follow these principles throughout development.

## 2.1 Modular Monolith First

Do not begin with microservices.

Build a modular monolith with strong domain boundaries.

```text
One Backend
│
├── Identity
├── Organizations
├── Messaging
├── AI
├── CRM
├── Receptionist
├── Helpdesk
├── Billing
├── Workflows
├── Analytics
└── Integrations
```

Each module must:
- expose a clean service interface,
- own its domain logic,
- avoid direct coupling with unrelated modules,
- communicate through typed application services/events where appropriate,
- be extractable into a microservice later if scaling requires it.

---

## 2.2 Database Is the Source of Truth

The LLM must never invent:
- product prices,
- appointment slots,
- ticket status,
- customer records,
- staff availability,
- payment status,
- inventory,
- order totals,
- SLA status,
- organization policy,
- employee data.

AI is used for:
- natural-language understanding,
- classification,
- summarization,
- extraction,
- conversational responses,
- reasoning over approved context,
- tool selection.

Business truth always comes from application services/database/API integrations.

---

## 2.3 Provider Abstraction

Never scatter vendor-specific SDK calls throughout the codebase.

Create provider abstractions for:

```text
MessagingProvider
AIProvider
PaymentProvider
StorageProvider
EmailProvider
CalendarProvider
EmbeddingProvider
NotificationProvider
```

Initial providers:

```text
MessagingProvider -> Twilio (WhatsApp / SMS / voice) (production)
                   -> Twilio WhatsApp sandbox (local development only)
AIProvider -> NVIDIA NIM
PaymentProvider -> Paystack
Database -> PostgreSQL / Supabase
Vector Search -> pgvector
Queue -> Redis + BullMQ
```

Whapi.Cloud is not an approved production dependency: it uses an unofficial
WhatsApp Web session, has no suitable commercial SLA, and is not appropriate
as a named processor for government or enterprise deployments. Twilio is the
official Meta Business Solution Provider used by this plan. Meta's 24-hour
service window and template approval rules still apply; see §96.

Twilio is the default implementation. The provider interface remains
replaceable so Meta Cloud or another approved provider can be added later.

Future providers must be replaceable without rewriting business logic.

---

## 2.4 Server-Side Secrets Only

The following must never be exposed to frontend code:

- Twilio credentials and webhook secrets
- NVIDIA API key
- Paystack secret key
- database credentials
- Supabase service-role keys
- JWT signing secrets
- webhook secrets
- SMTP credentials
- future Meta API credentials

Use environment variables and secret management.

---

## 2.5 Multi-Tenant by Design

Every tenant-owned table carries `organization_id`. Where branches are
relevant, it also carries `branch_id`.

Tenant isolation is enforced mechanically in three layers:

1. **Tenant context:** AsyncLocalStorage-backed context is populated from the
   authenticated session after validating active membership. Never read an
   organization ID from a body, query string, or header.
2. **Scoped Prisma client:** `packages/database` exports an extension that
   injects the context organization into tenant CRUD filters and creates.
   Application code uses this client; the raw client is restricted to the
   database package and migration scripts.
3. **Composite foreign keys:** child tables reference parents on
   `(id, organization_id)`, preventing cross-tenant references even if an
   application guard fails.

Postgres row-level security may be added later for the Government Edition; it
is not required for the pilot.

Every tenant-owned model must have a cross-tenant test that returns not-found,
never a permission error that leaks the record's existence.

Never trust organization identifiers coming directly from the browser without validating membership/permissions server-side.

---

## 2.6 Feature Entitlements

Products and features must be enabled through entitlements.

Do not hard-code logic like:

```text
if plan == "premium"
```

Use capability checks such as:

```text
crm.contacts.read
crm.pipeline.manage
receptionist.booking.use
helpdesk.ticket.create
helpdesk.sla.manage
restaurant.orders.manage
agents.builder.use
```

---

# 3. Recommended Technology Stack

## 3.1 Monorepo

Use:

- Turborepo
- pnpm
- TypeScript

Suggested structure:

```text
platform/
│
├── apps/
│   ├── web/
│   ├── admin/
│   ├── api/
│   ├── worker/
│   ├── receptionist-web/
│   ├── crm-web/
│   ├── helpdesk-web/
│   ├── restaurant-web/
│
├── packages/
│   ├── ui/
│   ├── config/
│   ├── database/
│   ├── auth/
│   ├── permissions/
│   ├── messaging/
│   ├── ai/
│   ├── billing/
│   ├── workflows/
│   ├── notifications/
│   ├── analytics/
│   ├── storage/
│   ├── integrations/
│   ├── observability/
│   └── shared-types/
│
├── services/
│   ├── core/
│   ├── receptionist/
│   ├── crm/
│   ├── helpdesk/
│   ├── restaurant/
│   └── agents/
│
├── prisma/
│   ├── schema.prisma
│   ├── migrations/
│   └── seed/
│
├── docs/
│   ├── architecture/
│   ├── api/
│   ├── runbooks/
│   └── security/
│
├── docker/
│
├── .github/
│   └── workflows/
│
└── README.md
```

Codex may refine this layout, but domain boundaries must remain clear.

---

# 4. Frontend Stack

Use:

- Next.js
- TypeScript
- Tailwind CSS
- shadcn/ui
- React Hook Form
- Zod
- TanStack Query where needed
- accessible responsive components
- mobile-first dashboard design

Shared UI package should contain reusable:

```text
Sidebar
Top Navigation
Command Palette
Tables
Data grids
Modal
Drawer
Forms
Charts
Contact Card
Conversation Pane
Inbox Layout
Ticket Detail
Appointment Card
Pipeline Board
Notification Center
Billing Components
Settings Components
Empty States
Loading States
Error States
```

---

# 5. Backend Stack

Recommended:

- Node.js
- NestJS OR well-structured Next.js backend modules
- PostgreSQL
- Prisma ORM
- Redis
- BullMQ
- Twilio Messaging API
- NVIDIA NIM
- pgvector
- Paystack
- object storage
- OpenTelemetry-compatible observability where practical

Preferred architecture:

```mermaid
flowchart TD
    UI[Next.js Frontend]
    API[Backend API]
    DB[(PostgreSQL)]
    REDIS[(Redis)]
    WORKER[Background Worker]
    TWILIO[Twilio]
    AI[NVIDIA NIM]
    PAY[Paystack]
    VECTOR[(pgvector)]

    UI --> API
    API --> DB
    API --> REDIS
    API --> WORKER
    WORKER --> TWILIO
    WORKER --> AI
    API --> PAY
    API --> VECTOR
```

---

# 6. Environments

Create:

```text
local
development
staging
production
```

Never use production credentials locally.

Suggested env files:

```text
.env.local
.env.development
.env.staging
.env.production
```

Never commit secrets.

---

# 7. Authentication and Authorization

Implement:

- email/password authentication initially,
- magic-link optional,
- OAuth optional later,
- MFA optional for normal SaaS,
- MFA strongly recommended for Helpdesk admin/enterprise accounts,
- refresh/session handling,
- account lockout protection,
- rate limiting,
- password reset.

Roles:

```text
OWNER
ADMIN
MANAGER
AGENT
VIEWER
```

Helpdesk-specific roles:

```text
HELPDESK_ADMIN
HELPDESK_MANAGER
HELPDESK_AGENT
DEPARTMENT_APPROVER
AUDITOR
REQUESTER
```

Permission checks must be enforced on backend, not just hidden in UI.

---

# 8. Organization Model

```mermaid
flowchart TD
    USER[User]
    ORG[Organization]
    BRANCH[Branch]
    MEMBERSHIP[Membership]
    PRODUCT[Enabled Products]
    STAFF[Staff]

    USER --> MEMBERSHIP
    MEMBERSHIP --> ORG
    ORG --> BRANCH
    ORG --> PRODUCT
    BRANCH --> STAFF
```

Core entities:

```text
User
Organization
OrganizationMembership
Branch
Role
Permission
Subscription
Plan
Entitlement
FeatureFlag
ApiKey
AuditLog
```

---

# 9. Product Segmentation Architecture

Each organization may independently activate:

```text
receptionist
crm
helpdesk
restaurant
```

Example:

```json
{
  "organizationId": "org_001",
  "products": {
    "receptionist": true,
    "crm": true,
    "helpdesk": true,
    "restaurant": false,
  }
}
```

Each product must:
- have independent routes,
- independent feature permissions,
- independent marketing pages,
- independent pricing,
- independent onboarding,
- share login/account/workspace where applicable.

---

# 10. Branding Architecture

Support:

```text
Platform Brand
│
├── Receptionist Brand
├── CRM Brand
├── Helpdesk Brand
├── Restaurant Brand
```

Later support white-label:

```text
Agency
│
├── custom logo
├── custom colors
├── custom domain
└── customer organizations
```

---

# 11. Messaging Architecture

Initial provider:

```text
Twilio WhatsApp Sandbox for local development
Twilio WhatsApp / SMS / Voice for production
```

Do not bind business logic directly to Twilio.

Create:

```ts
interface MessagingProvider {
  sendText(input: SendTextInput): Promise<MessageResult>;
  sendMedia(input: SendMediaInput): Promise<MessageResult>;
  markRead?(messageId: string): Promise<void>;
  getDeliveryStatus?(messageId: string): Promise<DeliveryStatus>;
}
```

Provider implementation:

```text
TwilioMessagingProvider
```

Future:

```text
MetaCloudMessagingProvider
TwilioMessagingProvider
InstagramMessagingProvider
TelegramMessagingProvider
SmsMessagingProvider
```

---

# 12. Inbound Message Pipeline

There is no third-party flow framework. The pipeline is:

```text
Provider webhook
    -> signature verification
    -> idempotency check (provider message ID)
    -> enqueue (BullMQ, key = conversationId)
    -> Conversation Orchestrator
    -> domain service (HelpdeskService / BookingService / CRMService)
    -> outbound message via MessagingProvider
```

The webhook handler performs verification, deduplication, and enqueue only,
then returns HTTP 200 within 200ms. All work happens in the worker. The
Conversation Orchestrator, AI Router, tool-calling layer, and domain services
remain the owners of flow and business logic.

---

# 13. AI Architecture

Initial provider:

```text
NVIDIA NIM
```

Create abstraction:

```ts
interface AIProvider {
  chat(input: ChatRequest): Promise<ChatResponse>;
  structuredOutput<T>(input: StructuredRequest<T>): Promise<T>;
  embed?(input: EmbedRequest): Promise<number[][]>;
}
```

Implement:

```text
NvidiaNimProvider
```

Future:

```text
OpenAIProvider
GeminiProvider
AnthropicProvider
LocalModelProvider
```

---

# 14. AI Router

Use different models/tasks where appropriate.

```mermaid
flowchart TD
    MSG[Incoming Message]
    ROUTER[AI Router]
    FAST[Fast Classification Model]
    STANDARD[Standard Conversational Model]
    REASON[Reasoning Model]
    EMBED[Embedding Model]

    MSG --> ROUTER
    ROUTER --> FAST
    ROUTER --> STANDARD
    ROUTER --> REASON
    ROUTER --> EMBED
```

Use:
- fast/cheap model for intent,
- standard model for normal chat,
- reasoning model only when necessary,
- embeddings for RAG.

---

# 15. Conversation Orchestrator

Core inbound flow:

```mermaid
flowchart TD
    M[Incoming Message]
    B[Resolve Business]
    C[Resolve Contact]
    CH[Resolve Channel]
    CONTEXT[Load Conversation Context]
    INTENT[Detect Intent]
    ROUTE[Route to Product Module]
    TOOL[Execute Business Tool]
    RESPONSE[Generate Response]
    SEND[Send Reply]
    LOG[Persist + Audit]

    M --> B
    B --> C
    C --> CH
    CH --> CONTEXT
    CONTEXT --> INTENT
    INTENT --> ROUTE
    ROUTE --> TOOL
    TOOL --> RESPONSE
    RESPONSE --> SEND
    SEND --> LOG
```

---

# 16. Shared Inbox

Build once and reuse everywhere.

Core entities:

```text
Conversation
Message
ConversationParticipant
ConversationAssignment
ConversationTag
ConversationStatus
ChannelAccount
```

Inbox views:

```text
All
Unread
Assigned to me
Unassigned
AI handled
Needs human
Sales
Bookings
Helpdesk
Orders
Closed
```

Conversation status:

```text
OPEN
AI_ACTIVE
WAITING_CUSTOMER
WAITING_STAFF
HUMAN_HANDOFF
RESOLVED
CLOSED
```

---

# 17. Human Handoff

Required for all conversational modules.

```mermaid
flowchart TD
    AI[AI Active]
    CONF[Confidence / Rule Check]
    HUMAN[Human Agent]
    RETURN[Return to AI]

    AI --> CONF
    CONF -->|Low confidence / explicit request| HUMAN
    HUMAN --> RETURN
    RETURN --> AI
```

User interface:

```text
AI Active

[ Take Over Conversation ]

When staff finishes:

[ Return to AI ]
```

All handoffs must be logged.

---

# 18. Shared Contact Model

Contacts belong to the core platform.

Example:

```text
Contact
├── name
├── phone
├── email
├── WhatsApp ID
├── source
├── tags
├── lifecycle status
├── CRM history
├── appointment history
├── order history
├── support history
└── conversation history
```

This allows cross-product customer intelligence.

---

# 19. AI Receptionist Module

## 19.1 Target Customers

- salons
- barbers
- clinics
- spas
- photographers
- consultants
- service businesses

## 19.2 Features

```text
Services
Staff
Locations
Schedules
Availability
Appointments
Deposits
Reminders
FAQs
Customers
Reviews
Human handoff
Shared inbox
Basic analytics
```

## 19.3 Customer Flow

```mermaid
flowchart TD
    W[WhatsApp]
    AI[AI Receptionist]
    ASK[Understand Request]
    AV[Check Availability]
    BOOK[Book Appointment]
    PAY[Collect Deposit]
    REMIND[Send Reminder]

    W --> AI
    AI --> ASK
    ASK --> AV
    AV --> BOOK
    BOOK --> PAY
    PAY --> REMIND
```

---

# 20. AI CRM Module

## 20.1 Features

```text
Contacts
Leads
Deals
Pipelines
Pipeline stages
Lead assignment
Tasks
Notes
Tags
Follow-ups
AI summaries
Lead qualification
Conversation history
Sales analytics
```

## 20.2 Pipeline Example

```mermaid
flowchart LR
    NEW[New Lead]
    QUAL[Qualified]
    PROP[Proposal]
    NEG[Negotiation]
    WON[Won]
    LOST[Lost]

    NEW --> QUAL
    QUAL --> PROP
    PROP --> NEG
    NEG --> WON
    NEG --> LOST
```

---

# 21. Enterprise / Government Helpdesk Module

This module is part of the initial MVP and must be production-quality enough for a controlled internal pilot.

The pilot should focus primarily on ICT support while allowing the architecture to expand into HR, Administration, Procurement, Finance, Facilities, and citizen-facing requests later.

---

# 22. Helpdesk Goals

Provide a conversational service desk reachable through WhatsApp and web.

Example:

```text
Employee:
"My Outlook keeps asking for my password."

System:
- identifies ICT request,
- detects Microsoft 365 authentication issue,
- checks knowledge base,
- attempts safe automated guidance,
- creates ticket if unresolved,
- assigns to relevant team,
- returns ticket number,
- tracks SLA,
- notifies employee,
- allows agent conversation,
- records resolution,
- produces reports.
```

---

# 23. Helpdesk Architecture

```mermaid
flowchart TD
    USER[Employee / Citizen]
    CHANNEL[WhatsApp / Web]
    BOT[AI Helpdesk Assistant]
    KB[Knowledge Base]
    CLASSIFY[Classification]
    TICKET[Ticket Engine]
    ROUTE[Department Routing]
    SLA[SLA Engine]
    AGENT[Human Agent]
    ESC[Escalation]
    RESOLVE[Resolution]
    REPORT[Reporting / Audit]

    USER --> CHANNEL
    CHANNEL --> BOT
    BOT --> KB
    BOT --> CLASSIFY
    CLASSIFY --> TICKET
    TICKET --> ROUTE
    ROUTE --> SLA
    SLA --> AGENT
    AGENT --> ESC
    AGENT --> RESOLVE
    RESOLVE --> REPORT
```

---

# 24. Initial Helpdesk Departments

Seed:

```text
ICT
Human Resources
Administration
Finance
Procurement
Facilities
General Enquiries
```

The initial pilot may expose only ICT.

---

# 25. ICT Helpdesk Categories

Seed:

```text
Microsoft 365
Password / Authentication
Email
Network
Wi-Fi
Internet
Hardware
Laptop/Desktop
Printer
Software Installation
Application Support
Cybersecurity
Phishing / Suspicious Email
Malware
Account Access
File Sharing
OneDrive / SharePoint
Teams
VPN
Other
```

---

# 26. Ticket Model

Suggested fields:

```text
Ticket
├── id
├── ticket_number
├── organization_id
├── branch_id
├── requester_contact_id
├── requester_user_id
├── department_id
├── category_id
├── subcategory_id
├── title
├── description
├── source
├── priority
├── status
├── assigned_agent_id
├── assigned_team_id
├── sla_policy_id
├── first_response_due_at
├── resolution_due_at
├── first_responded_at
├── resolved_at
├── closed_at
├── escalation_level
├── created_at
├── updated_at
└── metadata
```

Additional Ticket fields required by the pilot:

```text
is_confidential
reopened_count
source_message_id
resolution_summary
resolution_code
requester_verified
first_response_paused_ms
```

Supporting tenant-scoped tables required by the Helpdesk design are:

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

`teams` supports `assigned_team_id`; `ticket_attachments` supports file
validation. `requester_verified` follows §97, and
`first_response_paused_ms` records time spent in `WAITING_REQUESTER`.

Ticket priority:

```text
LOW
NORMAL
HIGH
URGENT
CRITICAL
```

Ticket status:

```text
NEW
OPEN
ASSIGNED
IN_PROGRESS
WAITING_REQUESTER
WAITING_INTERNAL
ESCALATED
RESOLVED
CLOSED
CANCELLED
```

---

# 27. Helpdesk Ticket Number

Generate human-readable IDs.

Example:

```text
ICT-2026-000001
ICT-2026-000002
```

Do not use sequential IDs alone as database identifiers.

Use UUID/ULID internally.

---

# 28. Ticket Creation Flow

```mermaid
flowchart TD
    MSG[Incoming Request]
    INTENT[Identify Intent]
    KB[Search Knowledge Base]
    SOLVE{Resolved automatically?}
    CREATE[Create Ticket]
    ROUTE[Route Department]
    PRIORITY[Assign Priority]
    SLA[Apply SLA]
    AGENT[Assign Agent]
    ACK[Send Ticket Number]

    MSG --> INTENT
    INTENT --> KB
    KB --> SOLVE
    SOLVE -->|Yes| ACK
    SOLVE -->|No| CREATE
    CREATE --> ROUTE
    ROUTE --> PRIORITY
    PRIORITY --> SLA
    SLA --> AGENT
    AGENT --> ACK
```

---

# 29. Helpdesk AI Responsibilities

AI may:

- classify requests,
- extract issue summary,
- suggest category,
- suggest priority,
- summarize conversations,
- retrieve knowledge,
- produce draft agent responses,
- identify duplicates,
- detect likely escalation,
- suggest resolution notes,
- translate/normalize informal messages.

AI must not:
- change ticket status without rules/authorization,
- close critical incidents automatically,
- invent organizational policies,
- claim an action was completed when it was not,
- expose sensitive ticket data to unauthorized users.

---

# 30. Helpdesk Knowledge Base

Entities:

```text
KnowledgeArticle
KnowledgeCategory
KnowledgeAttachment
KnowledgeVersion
KnowledgeFeedback
KnowledgeEmbedding
```

Article states:

```text
DRAFT
REVIEW
PUBLISHED
ARCHIVED
```

Only published articles should be used by the AI for employee-facing responses unless specifically configured otherwise.

---

# 31. Helpdesk RAG

```mermaid
flowchart TD
    DOC[Policies / FAQs / Guides]
    EXTRACT[Extract]
    CHUNK[Chunk]
    EMBED[Embed]
    VECTOR[pgvector]
    QUERY[Employee Question]
    SEARCH[Semantic Search]
    CONTEXT[Approved Context]
    AI[AI Answer]

    DOC --> EXTRACT
    EXTRACT --> CHUNK
    CHUNK --> EMBED
    EMBED --> VECTOR
    QUERY --> SEARCH
    SEARCH --> VECTOR
    VECTOR --> CONTEXT
    CONTEXT --> AI
```

Citations/source references should be stored with retrieved chunks.

---

# 32. Helpdesk SLA

SLA entity:

```text
SlaPolicy
├── name
├── priority
├── first_response_minutes
├── resolution_minutes
├── business_hours_only
├── escalation_rules
└── active
```

Example:

```text
Critical
First response: 15 minutes
Resolution target: 4 hours

High
First response: 30 minutes
Resolution target: 8 hours

Normal
First response: 4 hours
Resolution target: 2 business days

Low
First response: 1 business day
Resolution target: 5 business days
```

Make SLA configuration editable.

---

# 33. Escalation Engine

Possible rules:

```text
No first response before threshold
No progress before threshold
SLA breach
Critical ticket
VIP requester
Security incident
Repeated reopen
Manager escalation
```

Actions:

```text
Notify assigned agent
Notify team lead
Notify department manager
Increase escalation level
Create incident alert
Send email/WhatsApp notification
```

---

# 34. Helpdesk Assignment

Support:

```text
manual assignment
round-robin
least-loaded
category-based
department-based
branch-based
skill-based later
```

---

# 35. Helpdesk Dashboard

Main metrics:

```text
Open Tickets
Unassigned
In Progress
Waiting Requester
Resolved Today
SLA At Risk
SLA Breached
Average First Response
Average Resolution Time
Tickets by Category
Tickets by Department
Tickets by Agent
Tickets by Priority
Top Recurring Issues
```

---

# 36. Helpdesk Agent Screen

Layout:

```text
┌──────────────────────────────────────────────────────┐
│ Ticket ICT-2026-000342                               │
├──────────────────────────────────────────────────────┤
│ Requester: John Doe                                  │
│ Department: Finance                                  │
│ Priority: High                                       │
│ Category: Microsoft 365                              │
│ Status: In Progress                                  │
│ SLA: 01:42 remaining                                 │
├──────────────────────────────────────────────────────┤
│ Conversation                                         │
│                                                      │
│ User: Outlook keeps requesting my password.          │
│ AI Summary: Possible M365 authentication loop.       │
│                                                      │
│ Agent reply...                                       │
├──────────────────────────────────────────────────────┤
│ Suggested Knowledge                                  │
│ - Clear cached Office credentials                    │
│ - Microsoft 365 sign-in troubleshooting              │
├──────────────────────────────────────────────────────┤
│ [Reply] [Resolve] [Escalate] [Reassign]              │
└──────────────────────────────────────────────────────┘
```

---

# 37. Internal Government Pilot Mode

Create a configurable deployment mode:

```text
HELPDESK_PILOT_MODE=true
```

Pilot features:
- ICT department only,
- limited user group,
- dedicated WhatsApp test number,
- web dashboard,
- no automatic high-risk administrative actions,
- strong audit logging,
- limited AI permissions,
- controlled knowledge base,
- human review for sensitive responses.

---

# 38. Government Pilot Security Requirements

For workplace deployment:

- obtain internal authorization before production use,
- use a dedicated business/test WhatsApp account,
- do not use confidential employee documents in public AI endpoints without approval,
- minimize personal data,
- separate pilot and production databases,
- maintain audit trail,
- restrict admin roles,
- encrypt data in transit,
- encrypt secrets at rest,
- use HTTPS,
- log security events,
- establish backup/restore procedures,
- establish retention policy,
- document AI usage,
- document third-party processors,
- support deletion/export where required,
- implement incident response process.

---

# 39. Future Government Integrations

Architect but do not implement initially unless needed:

```text
Microsoft Entra ID / Active Directory
Microsoft 365
Exchange Online
Teams
SharePoint
ServiceNow
Asset Management
HR System
ERP
Document Management
SSO
SCIM
```

Integration adapters must be separate modules.

---

# 40. Helpdesk Audit Log

Audit all:

```text
ticket created
ticket viewed
ticket updated
assignment changed
priority changed
status changed
SLA changed
AI suggestion generated
human takeover
knowledge article used
comment added
attachment downloaded
ticket exported
user role changed
configuration changed
login failures
```

Audit entries must be immutable from normal application UI.

---

# 41. Helpdesk Reports

Support:

```text
Ticket volume by date
Tickets by department
Tickets by category
Tickets by priority
Tickets by agent
SLA performance
Average first response time
Average resolution time
Reopen rate
Recurring incidents
Knowledge deflection rate
AI resolution rate
Escalation rate
Requester satisfaction
```

CSV export first.

PDF later.

---

# 42. Restaurant Commerce Module

Architect from start, implement later.

Modules:

```text
Product
Menu
Category
Modifier
Inventory
Cart
Order
OrderItem
Payment
KitchenStatus
Delivery
Discount
Customer
Analytics
```

Flow:

```mermaid
flowchart TD
    W[WhatsApp]
    AI[AI]
    MENU[Menu]
    CART[Cart]
    PAY[Paystack]
    KITCHEN[Kitchen]
    DELIVERY[Delivery]

    W --> AI
    AI --> MENU
    MENU --> CART
    CART --> PAY
    PAY --> KITCHEN
    KITCHEN --> DELIVERY
```

---

# 44. Tool Calling

AI must access business capabilities through explicit tool definitions.

Example tools:

```text
searchKnowledge()
findContact()
createLead()
updateLead()
checkAvailability()
bookAppointment()
createPaymentLink()
createTicket()
getTicketStatus()
searchMenu()
createOrder()
handoffToHuman()
```

Every tool:
- validates permissions,
- validates tenant scope,
- validates input,
- logs invocation,
- returns structured output.

---

# 45. Workflow Engine

Initial workflows may be code-configured.

Future visual builder.

Core abstractions:

```text
Trigger
Condition
Action
Delay
Branch
Webhook
Approval
AI Step
Human Step
```

Example:

```mermaid
flowchart TD
    T[New WhatsApp Message]
    C{Booking intent?}
    A[Check Availability]
    YES[Offer Slot]
    NO[Route Elsewhere]

    T --> C
    C -->|Yes| A
    A --> YES
    C -->|No| NO
```

---

# 46. Payment Abstraction

Initial provider:

```text
Paystack
```

Interface:

```ts
interface PaymentProvider {
  createCheckout(input: CreateCheckoutInput): Promise<CheckoutResult>;
  verifyTransaction(reference: string): Promise<PaymentVerification>;
  refund?(input: RefundInput): Promise<RefundResult>;
}
```

Future:

```text
Flutterwave
Stripe
Bank-transfer verification
```

---

# 47. Database Model

Core tables/entities:

```text
users
organizations
organization_memberships
branches
roles
permissions
role_permissions
subscriptions
plans
plan_entitlements
feature_flags
audit_logs

contacts
contact_tags
channels
channel_accounts
conversations
conversation_participants
conversation_assignments
messages
message_attachments

ai_agents
ai_agent_versions
ai_runs
ai_usage
knowledge_sources
knowledge_documents
knowledge_chunks
embeddings

services
staff
staff_schedules
appointments
appointment_status_history

pipelines
pipeline_stages
leads
deals
deal_activities
tasks
notes

departments
helpdesk_categories
tickets
ticket_comments
ticket_status_history
ticket_assignments
sla_policies
sla_events
escalations
knowledge_articles

products
menus
menu_items
orders
order_items
payments

workflows
workflow_steps
workflow_runs
workflow_run_steps

notifications
webhook_endpoints
webhook_deliveries
```

---

# 48. Database Requirements

Use:
- UUID or ULID primary keys,
- timestamps,
- foreign keys,
- indexes on organization_id,
- indexes on search fields,
- unique constraints where appropriate,
- soft delete only where business/legal need exists,
- migrations for every schema change,
- seed scripts for development/test data.

Never manually alter production schema.

---

# 49. Event Model

Useful internal events:

```text
conversation.message.received
conversation.message.sent
conversation.handoff.requested

contact.created

appointment.created
appointment.cancelled

lead.created
deal.stage_changed

ticket.created
ticket.assigned
ticket.escalated
ticket.resolved
ticket.sla_at_risk
ticket.sla_breached

payment.completed

workflow.triggered

ai.run.completed
ai.run.failed
```

These may initially use in-process events + BullMQ.

---

# 50. Queue and Background Jobs

Use Redis + BullMQ.

Jobs:

```text
AI response generation
message sending
appointment reminders
ticket SLA checks
ticket escalation
email sending
webhook delivery
knowledge ingestion
embedding generation
report generation
analytics aggregation
data cleanup
retry operations
```

Implement retries and dead-letter handling.

---

# 51. Notifications

Support:

```text
In-app
WhatsApp
Email
SMS later
Push later
```

Examples:
- appointment reminder,
- new lead assigned,
- ticket assigned,
- SLA at risk,
- payment received,
- conversation handoff requested.

---

# 52. Analytics

Track product metrics.

Core:

```text
active organizations
active users
messages
AI runs
AI token/usage cost
active conversations
human handoffs
subscriptions
MRR
trial conversion
churn
```

Receptionist:

```text
appointments
booking conversion
deposits
no-show rate
```

CRM:

```text
lead conversion
pipeline value
win rate
response time
```

Helpdesk:

```text
ticket volume
first response
resolution time
SLA compliance
AI deflection
escalations
```

---

# 53. Cost Monitoring

Store usage per organization.

Track:

```text
AI requests
AI input/output tokens if provider returns them
Twilio/API requests
messages
storage
embeddings
background jobs
```

Eventually use for:
- billing,
- quotas,
- overage charges,
- profitability analysis.

---

# 54. Subscription Model

Examples:

## Receptionist

```text
Starter
Business
Multi-Branch
```

## CRM

```text
CRM Starter
CRM Sales
CRM Business
```

## Helpdesk

```text
Helpdesk Pilot
Helpdesk Business
Helpdesk Enterprise
```

## Restaurant

```text
Food Starter
Food Growth
Food Pro
```

# 55. Cross-Selling

A customer can add products without another account.

Example:

```text
Existing:
AI Receptionist

Add:
CRM

```

Use entitlement activation.

---

# 56. Product Routes

Example:

```text
/app
/app/inbox
/app/contacts
/app/settings

/app/receptionist
/app/receptionist/appointments
/app/receptionist/services
/app/receptionist/staff

/app/crm
/app/crm/leads
/app/crm/pipelines
/app/crm/deals

/app/helpdesk
/app/helpdesk/tickets
/app/helpdesk/departments
/app/helpdesk/categories
/app/helpdesk/sla
/app/helpdesk/knowledge
/app/helpdesk/reports

/app/restaurant
```

---

# 57. Independent Product Landing Pages

Example:

```text
/receptionist
/crm
/helpdesk
/restaurant
```

Each needs:
- unique headline,
- industry-specific messaging,
- feature list,
- screenshots,
- pricing,
- CTA,
- signup flow.

Shared backend/account.

---

# 58. API Design

Use REST initially unless there is a strong reason for GraphQL.

Suggested route groups:

```text
/api/v1/auth
/api/v1/organizations
/api/v1/users
/api/v1/contacts
/api/v1/conversations
/api/v1/messages
/api/v1/ai
/api/v1/appointments
/api/v1/crm
/api/v1/helpdesk
/api/v1/orders
/api/v1/payments
/api/v1/workflows
/api/v1/integrations
/api/v1/admin
```

Use:
- Zod/class-validator,
- typed DTOs,
- consistent error format,
- pagination,
- rate limiting,
- request IDs,
- structured logging.

---

# 59. Webhook Endpoints

Initial:

```text
/webhooks/twilio
/webhooks/paystack
```

Future:

```text
/webhooks/meta
/webhooks/instagram
/webhooks/email
```

Webhook requirements:
- validate source,
- deduplicate,
- store delivery ID,
- return quickly,
- queue heavy work,
- log failures,
- retry internal processing safely.

---

# 60. Idempotency

Required for:
- webhooks,
- payment processing,
- ticket creation where triggered externally,
- order creation,
- appointment creation,
- message sending where retries occur.

Use idempotency keys.

---

# 61. Security

Implement:

```text
HTTPS
secure headers
CSRF protection where relevant
XSS mitigation
SQL injection prevention
input validation
rate limiting
RBAC
tenant authorization
secure session cookies
MFA option
password policy
secrets management
webhook verification
audit logs
file type validation
virus scanning later
backup encryption
```

---

# 62. Data Privacy

Design for:
- data minimization,
- export,
- deletion/retention policy,
- organization-specific retention,
- access audit,
- confidential-ticket restrictions,
- role-based knowledge access,
- tenant separation.

For government pilot, do not upload sensitive or classified data to public AI services without organizational authorization.

---

# 63. Observability

Implement:

```text
structured logs
request IDs
error tracking
metrics
queue metrics
database health
webhook logs
AI logs
provider latency
provider errors
message delivery status
```

Do not log secrets or full sensitive payloads unnecessarily.

---

# 64. Backups

Minimum:
- automated PostgreSQL backups,
- restore test procedure,
- object storage backups where necessary,
- environment/config backup,
- disaster recovery documentation.

For workplace pilot, define:
- Recovery Point Objective,
- Recovery Time Objective,
- owner responsible for restore.

---

# 65. Testing Strategy

## Unit Tests

Test:
- domain services,
- permission checks,
- classification helpers,
- SLA logic,
- entitlement logic,
- billing logic,
- validators.

## Integration Tests

Test:
- database repositories,
- Twilio adapter,
- NVIDIA adapter,
- Paystack adapter,
- queue processing,
- webhook processing.

## End-to-End

Test critical flows:

```text
signup
organization setup
connect WhatsApp
incoming message
AI response
human takeover
appointment booking
lead creation
ticket creation
ticket assignment
ticket resolution
SLA escalation
payment verification
```

---

# 66. Helpdesk Pilot Acceptance Tests

Pilot is ready only if:

1. employee can submit ICT issue through WhatsApp,
2. contact/requester is identified,
3. issue is categorized,
4. knowledge lookup works,
5. unresolved issue creates ticket,
6. ticket number returns to requester,
7. agent sees ticket in dashboard,
8. agent can assign/reassign,
9. agent can reply,
10. requester receives reply,
11. SLA countdown works,
12. at-risk escalation works,
13. resolution can be recorded,
14. requester receives closure message,
15. audit log captures changes,
16. report shows ticket metrics,
17. unauthorized users cannot access tickets,
18. tenant boundary tests pass.

---

# 67. Seed Data

Create development seeds for:

Organizations:

```text
Demo Salon
Demo Restaurant
Demo Company
Demo Government ICT Department
```

Users:

```text
Owner
Admin
Manager
Helpdesk Agent
Sales Agent
Viewer
```

ICT categories and SLA policies must be seeded.

---

# 68. Super Admin

Build separate internal admin.

Features:

```text
Organizations
Users
Subscriptions
Plans
Entitlements
Usage
AI usage
Messaging usage
Failed webhooks
Queue health
Provider status
Audit logs
Feature flags
Support tools
```

Super admin actions must themselves be audited.

---

# 69. Development Roadmap

## Phase 0 — Repository Foundation

Build:
- Turborepo
- package structure
- linting
- formatting
- TypeScript config
- testing framework
- CI
- environment validation
- base Docker files
- README

Acceptance:
- all apps boot,
- CI passes,
- local setup documented.

---

# 70. Phase 1 — Core Platform

Build:
- auth,
- users,
- organizations,
- memberships,
- branches,
- roles,
- permissions,
- entitlements,
- feature flags,
- PostgreSQL,
- Prisma migrations,
- Redis,
- audit logs,
- shared UI shell.

Acceptance:
- multi-tenant organization can be created,
- membership checks work,
- unauthorized cross-tenant access is blocked.

---

# 71. Phase 2 — Messaging + AI

Build:
- MessagingProvider interface,
- Twilio provider,
- incoming webhook,
- shared conversation model,
- AIProvider interface,
- NVIDIA NIM provider,
- AI router,
- message pipeline,
- shared inbox,
- human handoff.

Acceptance:
- WhatsApp message reaches system,
- system stores conversation,
- NVIDIA can generate reply,
- reply is sent through Twilio,
- human can take over.

---

# 71.5. Phase 2.5 — Pilot Readiness Gate

Before the Helpdesk pilot begins, complete the external prerequisites:

- Meta Business verification submitted,
- WhatsApp Business Account created,
- pilot number provisioned,
- initial WhatsApp templates submitted for approval,
- written internal authorization obtained for the pilot.

Verification and template approval have multi-day external latency and must
start before implementation reaches the pilot gate.

---

# 72. Phase 3 — Helpdesk MVP

Build first because it will be piloted internally.

Build:
- departments,
- categories,
- tickets,
- ticket numbering,
- assignments,
- comments,
- status history,
- priorities,
- SLA engine,
- escalation,
- knowledge base,
- RAG,
- dashboard,
- reports,
- requester notifications,
- agent conversation integration,
- audit logging,
- super admin operations,
- queue/provider observability,
- rate limiting.

Acceptance:
- all Helpdesk Pilot Acceptance Tests pass.

---

# 73. Phase 4 — AI Receptionist

Build:
- services,
- staff,
- schedules,
- availability,
- appointments,
- reminders,
- deposits,
- receptionist AI tools,
- appointment dashboard.

Acceptance:
- natural language booking works,
- AI only offers actual database availability,
- payment/deposit flow can be enabled.

---

# 74. Phase 5 — CRM Foundation

Build:
- leads,
- pipelines,
- stages,
- deals,
- tasks,
- notes,
- tags,
- AI lead qualification,
- shared contact history,
- reports.

Acceptance:
- WhatsApp lead can be created automatically,
- sales agent can move deal through pipeline,
- AI can summarize conversation safely.

---

# 75. Phase 6 — Commercial Hardening

Build:
- subscriptions,
- Paystack billing,
- usage quotas,
- plan entitlements,
- onboarding,
- trial management,
- backup runbooks,
- security review,
- terms/privacy pages,
- production deployment.

---

# 76. Phase 7 — Restaurant Commerce

Implement from existing core.

---

# 78. Deployment

Early:

```mermaid
flowchart TD
    USER[Users]
    CF[Cloudflare / DNS]
    WEB[Next.js]
    API[API]
    WORKER[Worker]
    DB[(PostgreSQL)]
    REDIS[(Redis)]
    STORAGE[(Object Storage)]
    TWILIO[Twilio]
    NVIDIA[NVIDIA NIM]

    USER --> CF
    CF --> WEB
    WEB --> API
    API --> DB
    API --> REDIS
    REDIS --> WORKER
    WORKER --> TWILIO
    WORKER --> NVIDIA
    API --> STORAGE
```

Possible deployment:
- Vercel for frontend,
- Railway/Render/Fly/VPS for API/worker,
- Supabase/PostgreSQL,
- Upstash/managed Redis,
- Cloudflare for DNS/security.

Production provider may be changed later.

---

# 79. Development Cost Strategy

During development prefer free/low-cost tiers:

```text
Twilio -> WhatsApp sandbox for development; production usage-based pricing
NVIDIA NIM -> Free development endpoint where available
Supabase -> Free development tier
Vercel -> Free development tier
GitHub -> Free
Paystack -> No setup fee; transaction-based
```

Do not architect based on free-tier limits.

---

# 80. Codex Execution Rules

Codex must not attempt the entire platform in one giant change.

Work phase by phase.

For every phase:

1. inspect current repository,
2. summarize current architecture,
3. propose exact files to create/change,
4. implement smallest coherent milestone,
5. run lint,
6. run type checks,
7. run tests,
8. run database migration validation,
9. document changes,
10. commit only when milestone is stable.

Do not skip tests to move faster.

---

# 81. Codex Coding Standards

Required:

- strict TypeScript,
- no `any` unless justified,
- Zod validation,
- typed DTOs,
- dependency inversion for external providers,
- repositories/services separated from controllers,
- no business logic inside React components,
- no direct DB access from frontend,
- no provider secrets in client code,
- no raw SQL unless necessary,
- clean migrations,
- reusable components,
- comments only where intent is not obvious.

---

# 82. Codex Change Discipline

Avoid:
- premature abstraction,
- premature microservices,
- massive files,
- circular dependencies,
- hard-coded product plans,
- hard-coded organization IDs,
- hard-coded provider keys,
- embedded prompts duplicated across code,
- AI calls without timeout/retry,
- webhook processing without idempotency,
- provider-specific models leaking into UI.

---

# 83. Prompt Management

Store AI system prompts centrally.

Example:

```text
packages/ai/prompts/
├── core/
├── receptionist/
├── crm/
└── helpdesk/
```

Prompts must be:
- versioned,
- testable,
- configurable,
- never treated as authorization controls.

---

# 84. Helpdesk Prompt Safety

Helpdesk system prompt must explicitly state:

- do not disclose confidential data,
- only use approved knowledge,
- do not invent policy,
- do not claim ticket actions occurred unless tool confirms success,
- escalate uncertainty,
- recognize security incidents,
- prioritize human review for high-risk issues.

---

# 85. Helpdesk Security Incident Rules

If intent appears to be:

```text
phishing
malware
account compromise
data breach
ransomware
lost device
credential theft
suspicious login
```

Then:
- classify as security-related,
- apply appropriate priority,
- avoid unsafe troubleshooting,
- create/escalate ticket,
- notify designated ICT/security role according to configuration.

---

# 86. Initial Pilot Scenario

Target initial demonstration:

```text
Employee sends WhatsApp:
"My laptop can't connect to office Wi-Fi."

System:
1. recognizes requester,
2. detects ICT/network issue,
3. searches approved Wi-Fi troubleshooting article,
4. sends safe steps,
5. asks whether resolved,
6. if no, creates ICT ticket,
7. returns ICT-2026-XXXXXX,
8. assigns ICT support agent,
9. SLA timer starts,
10. agent sees conversation and ticket,
11. agent replies,
12. employee receives reply,
13. agent resolves ticket,
14. employee receives closure,
15. metrics update.
```

This should be one of the first end-to-end demos.

---

# 87. Second Pilot Scenario

```text
Employee:
"I think this email is phishing."

System:
1. detects cybersecurity intent,
2. advises user not to click links,
3. creates high-priority security ticket,
4. records relevant metadata,
5. escalates to configured ICT/security role,
6. does not ask employee to forward sensitive credentials,
7. logs action,
8. sends ticket reference.
```

---

# 88. Third Pilot Scenario

```text
Employee:
"Outlook keeps asking for my password."

System:
1. classifies Microsoft 365/authentication,
2. searches KB,
3. provides approved troubleshooting,
4. optionally creates ticket,
5. agent sees AI summary.
```

---

# 89. Pilot Feedback

Add simple feedback:

```text
Was this helpful?
👍 Yes
👎 No
```

For closed tickets:

```text
Rate support:
1-5
```

Store feedback.

---

# 90. Commercial Helpdesk Evolution

After internal pilot, package Helpdesk for external sale.

Potential customers:
- government agencies,
- ministries,
- universities,
- NGOs,
- banks,
- medium/large companies,
- schools,
- health institutions.

Potential packages:

```text
Helpdesk Starter
Helpdesk Business
Helpdesk Enterprise
Government Edition
```

Government Edition may include:
- private deployment,
- SSO,
- enhanced audit,
- stricter retention,
- dedicated support,
- custom integrations,
- optional private AI.

---

# 91. Definition of Done

A feature is not done unless:

- functional requirement implemented,
- tenant scoping enforced,
- permission checks enforced,
- validation implemented,
- unit/integration tests added,
- logging added where required,
- error handling implemented,
- loading/error states implemented,
- accessibility considered,
- documentation updated,
- no secrets exposed,
- migration included if schema changed.

Also required:

- a cross-tenant denial test exists for every new tenant-owned model,
- every outbound notification has an approved template or explicit
  in-window justification (§96),
- every AI call path passes through the safety envelope (§98),
- every external side effect is idempotent (§60).

---

# 92. First Codex Task

Codex should begin with:

```text
PHASE 0 + PHASE 1
```

Specifically:

1. initialize/inspect monorepo,
2. configure Turborepo + pnpm,
3. create web/api/worker apps,
4. create shared packages,
5. configure PostgreSQL + Prisma,
6. implement User/Organization/Membership/Role/Permission,
7. implement tenant context middleware,
8. implement audit log foundation,
9. implement feature entitlement model,
10. add tests proving cross-tenant access is denied,
11. document local startup.

Do not begin Receptionist/CRM/Restaurant until the shared foundation is stable.

Helpdesk is the first product module after Messaging + AI foundation.

---

# 93. Final Target Architecture

```mermaid
flowchart TD
    CHANNELS[WhatsApp / Instagram / Web / Telegram / Email]
    GATEWAY[Messaging Gateway]
    CORE[Core Platform]
    AI[AI Gateway]
    DATA[(PostgreSQL + pgvector)]
    QUEUE[Redis + Workers]
    BILLING[Billing]
    REC[AI Receptionist]
    CRM[AI CRM]
    HELP[Helpdesk]
    FOOD[Restaurant Commerce]

    CHANNELS --> GATEWAY
    GATEWAY --> CORE
    CORE --> AI
    CORE --> DATA
    CORE --> QUEUE
    CORE --> BILLING
    CORE --> REC
    CORE --> CRM
    CORE --> HELP
    CORE --> FOOD
    CORE --> AGENT
```

---

# 94. Commercial Architecture Summary

Build:

```text
ONE PLATFORM
```

Sell:

```text
MULTIPLE PRODUCTS
```

Customers may buy:

```text
ONE MODULE
```

or:

```text
MULTIPLE MODULES
```

The technical foundation remains shared.

The first real implementation priority is:

```text
1. Core Platform
2. Messaging
3. NVIDIA AI
4. Helpdesk
5. AI Receptionist
6. CRM
7. Commercial hardening
8. Restaurant
```

The Helpdesk module should be used as the first serious internal operational pilot because it exercises the most important platform capabilities:

```text
Messaging
AI
RAG
Contacts
Authentication
Roles
Workflow
Human handoff
Notifications
Audit
Analytics
Security
Multi-tenancy
```

Once Helpdesk is stable, much of the platform foundation needed for every other product will already exist.

---

# 95. Instruction to Codex

Treat this document as the authoritative implementation blueprint.

When implementation details are ambiguous:

1. preserve modularity,
2. preserve tenant isolation,
3. prefer simple production-ready patterns,
4. do not add unnecessary dependencies,
5. keep providers replaceable,
6. keep AI outside the source-of-truth path,
7. prioritize Helpdesk pilot reliability and auditability,
8. keep future commercial segmentation possible,
9. document important decisions using ADRs,
10. never sacrifice security for convenience.

Before making major architecture changes, Codex should document the reason and impact.

---

# 96. WhatsApp Messaging Windows and Templates

Meta permits free-form WhatsApp replies only within 24 hours of the
requester's most recent inbound message. Outside that window, only an
approved template may be sent. This applies through Twilio as well.

Required tenant-scoped entity:

```text
MessageTemplate
|-- id
|-- organization_id
|-- content_sid
|-- friendly_name
|-- language
|-- category              (UTILITY | AUTHENTICATION | MARKETING)
|-- body_variables        (ordered variable schema)
|-- status                 (DRAFT | SUBMITTED | APPROVED | REJECTED | PAUSED)
|-- rejection_reason
`-- version
```

`Conversation` stores `last_inbound_at`. Before every send, the messaging
service derives `isWithinServiceWindow`.

- Inside the window, free-form messages are permitted.
- Outside the window, the send must resolve to an approved organization and
  language-specific template.
- If no template exists, fail loudly to a dead-letter queue with a distinct
  error code. Never silently send free-form or drop the notification.
- Template submission and approval synchronization require an admin screen
  and polling job.
- Phase 3 seeds templates for ticket created, ticket assigned, agent replied,
  SLA breach, ticket resolved, and satisfaction request.
- Marketing templates and broadcast capability are out of scope for Helpdesk.

If WhatsApp is closed and no template applies, notify through email and an
in-app notification. Notifications must not be lost.

---

# 97. Requester Identity Binding

A WhatsApp phone number is an unverified identifier. Unbound contacts may
create a general enquiry, but may not read ticket history, view another
requester's tickets, or trigger account actions.

Enrollment:

```text
employee message -> contact binding check -> request staff identifier
-> directory lookup -> OTP to organization-controlled work email
-> validate OTP -> bind Contact to User and audit the event
```

Store on `Contact`:

```text
verified_user_id
verified_at
verification_method
```

The normal UI cannot rebind a number. An administrator may rebind it only
through an audited action. OTP delivery goes to the organization-controlled
email or Entra ID account, never to the WhatsApp number itself. The pilot
uses a seeded staff directory; an Entra adapter may replace it later.

---

# 98. AI Safety Envelope

All AI calls pass through middleware in `packages/ai`; callers do not
implement these controls independently.

**Redaction:** before a payload leaves for NVIDIA NIM, redact or tokenize
account numbers, staff identifiers, national IDs, third-party full email
addresses, unapproved attachment contents, and fields marked `sensitive`.
Redaction is on by default. Relaxing it requires an organization setting and
an audit entry.

**Spend ceiling:** enforce `ai_monthly_cap_ngn` before every call. Notify at
80%; at 100%, stop AI calls and route conversations to human handoff with an
in-product banner. Record model, token counts, latency, cost, organization,
conversation, and outcome in `ai_usage_records`.

**Loop and timeout budget:** every orchestrator run has maximum tool-call
iterations, wall-clock duration, and provider retries. Exceeding any limit
hands off to a human and records the reason. An AI run may not recursively
trigger another AI run.

---

# 99. Concurrency, Ordering, and Numbering

Inbound jobs for one conversation use the conversation ID as a BullMQ group
key and process sequentially. If queue ordering cannot guarantee this, use a
Postgres advisory lock on the conversation for the run. Outbound messages use
the same key so replies arrive in composition order.

Ticket display numbers such as `ICT-2026-000342` are not primary keys. Allocate
the sequential component using a counter keyed by
`(organization_id, department_code, year)` updated in the ticket transaction
with `UPDATE ... RETURNING`, or a dedicated Postgres sequence per key. Add a
unique constraint on `(organization_id, ticket_number)`.

Webhook deduplication uses:

```text
processed_events(provider, provider_event_id) UNIQUE
```

Insert before processing. A uniqueness conflict means the event was already
processed; acknowledge it and stop.

---

# 100. Business Calendar

SLA arithmetic must use one `BusinessTimeService`. It accepts a start instant,
business-minute duration, and calendar, and returns the due instant. No other
code performs SLA date maths.

```text
BusinessCalendar
|-- id
|-- organization_id
|-- name
|-- timezone              (default Africa/Lagos)
|-- working_days
`-- is_default

Holiday
|-- id
|-- calendar_id
|-- date
|-- name
`-- recurring
```

Holidays are editable data, not a hard-coded list, because Nigerian public
holidays include moveable dates. Seed the current year and prompt an
administrator to confirm each year.

Schedule SLA timers with BullMQ delayed jobs at the computed due instant.
Reschedule when priority, calendar, or SLA policy changes; cancel on first
response or resolution. A nightly reconciliation job catches drift.

---

# 101. Entitlements versus Feature Flags

An **entitlement** is what an organization purchased or was granted; it
changes only through billing or an audited admin action. A **feature flag** is
a rollout, testing, or incident-response switch and is independent of
billing.

Every capability check resolves entitlement first, then flag. A flag can
withhold an entitled capability but never grant one. Call sites use one
`can(capability)` helper and never read plans, subscriptions, or flags
directly.

---

# 102. Billing Realities on Paystack

- Implement dunning for failed card authorizations: retry schedule,
  notifications, grace period, then downgrade.
- Store `grace_period_ends_at`. During grace, preserve read access and remove
  paid-module write access instead of locking the customer out.
- Support audited manual invoices for bank transfer and USSD; an admin may
  mark payment received and extend entitlement by one period.
- Store prices as integer kobo, never floats. The pilot currency is NGN.
- Reconcile Paystack webhooks against a nightly transaction pull because
  webhooks are at-least-once and may occasionally be missing.

---

# 103. Conversational Ticket Intake

Ticket intake over WhatsApp is persisted slot filling, not an open-ended
prompt. The state machine owns sequence; AI resolves only the current slot.

## 103.1 Persisted state machine

```text
IntakeStep = DEPARTMENT | CATEGORY | DESCRIPTION | CONFIRM | DONE | HANDOFF

TicketIntake
|-- id
|-- organization_id
|-- conversation_id
|-- step
|-- department_id
|-- category_id
|-- description
|-- slot_attempts
|-- started_at
|-- last_activity_at
`-- expires_at
```

Store this in `ticket_intakes`, not conversation metadata. Abandoned intakes
expire, and per-step drop-off is a pilot metric. Each inbound message
advances at most one step. Transitions are pure functions with unit tests and
no AI dependency.

## 103.2 One-slot AI resolution

```ts
interface SlotResolver<T> {
  resolve(input: string, context: IntakeContext): Promise<{
    value: T | null
    confidence: number
    clarification?: string
  }>
}
```

Department and category resolvers receive seeded lists and return IDs from
those lists; they never invent names. The description is free text but still
passes minimum-length validation and the §98 redaction pass.

## 103.3 Prefill, confirmation, and handoff

For a rich opening message, resolve department and category immediately and
skip high-confidence slots. At `CONFIRM`, show a summary. A correction jumps
back to the targeted slot rather than restarting intake.

Enter `HANDOFF` when confidence is below threshold twice, any slot exceeds
three attempts, the requester asks for a person, the message is a security
incident, or the AI safety envelope terminates the run. Preserve the partial
state for the agent.

At `DONE`, call the existing `HelpdeskService.createTicket()` so web and
WhatsApp intake share validation, numbering, SLA, and audit behaviour. Return
the ticket number in the same worker run.

Recommended file layout:

```text
services/helpdesk/intake/
|-- stateMachine.ts
|-- intake.service.ts
|-- slots/department.ts
|-- slots/category.ts
|-- slots/description.ts
|-- slots/confirmation.ts
`-- prompts/
```

The Conversation Orchestrator routes to `intake.service.ts` when an active
intake exists, and to normal intent detection otherwise.

Required tests cover every transition and correction path, low-confidence
handoff, rich-message prefill, expiry, cross-tenant invisibility, and exactly
one ticket under duplicate delivery of the same inbound message.

End of master implementation specification.
