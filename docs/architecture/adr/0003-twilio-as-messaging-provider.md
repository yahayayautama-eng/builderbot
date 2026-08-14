# ADR 0003: Twilio as messaging provider

- Status: Accepted
- Date: 2026-08-12

## Context

The pilot needs an official WhatsApp integration with a usable operational path, and the platform may later need SMS and voice fallback. Unofficial WhatsApp Web sessions create account-ban, SLA, and processor-compliance risk.

## Decision

Use Twilio as the production MessagingProvider for WhatsApp, SMS, and voice. Use the Twilio WhatsApp Sandbox for local development. Keep all provider calls behind the MessagingProvider abstraction and enforce Meta service-window and template rules.

## Consequences

The pilot has a supported provider path and one account for multiple channels. Twilio usage costs money, sender and template approval remain external dependencies, and provider-specific identifiers must stay inside the adapter.

## Alternatives considered

Whapi.Cloud was rejected for production because it uses an unofficial WhatsApp Web session and lacks the required enterprise-grade SLA and processor posture. Direct Meta Cloud API remains possible behind the same interface but is not the current operational choice.
