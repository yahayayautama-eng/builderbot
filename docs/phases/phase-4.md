# Phase 4 — AI Receptionist

## Scope

Implement services, staff, schedules, availability, appointments, reminders, deposits, receptionist AI tools, and the appointment dashboard on the shared platform foundation.

## Master plan sections

Implement §§13–18, 19, 46, 49–53, 60–65, 91, 96, 98–103. Reuse the messaging, tenant, AI safety, calendar, notification, and audit rules already established in earlier phases.

## Acceptance criteria

- A customer can discover a service and request an appointment in natural language.
- The system offers only real database availability and prevents double booking.
- Staff schedules, business calendars, reminders, deposits, and cancellation behavior are tenant-scoped and audited.
- AI tool calls validate permissions, tenant scope, and input.
- Payment/deposit activation can remain disabled without breaking booking.

## Exit condition

Phase 4 exits when natural-language booking works against real availability, concurrent booking conflicts are safe, and the appointment dashboard passes its operational tests.
