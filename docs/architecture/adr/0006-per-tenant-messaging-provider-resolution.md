# ADR 0006: Per-tenant messaging provider resolution

- Status: Accepted
- Date: 2026-08-12

## Context

ADR 0003 selected Twilio as the production MessagingProvider and constructed it
once from platform environment variables. Tenants that bring their own WhatsApp
Business Account need to send through their own credentials, and a single
platform-level provider cannot express that.

Sender identity, template approval, and message billing are all bound to the
credentialed provider account. A tenant's approved templates exist only inside
that account: Twilio addresses them by `ContentSid`, Meta by name and language
within the tenant's WABA.

## Decision

Resolve the messaging provider per `ChannelAccount` rather than per deployment.
`resolveMessagingProvider(account, env)` builds the provider from the account's
stored credentials; `ChannelAccount.provider` accepts `twilio` and `meta`.

Resolution fails closed. When credentials for the account's provider are missing
or unusable, the send raises `ProviderConfigError` (HTTP 503) rather than falling
back to another provider, because a substitute would message the customer from a
different business identity and could not resolve the tenant's template anyway.

Credentials are proven at write time: registering a channel account calls the
provider's identity endpoint and rejects the request if it fails. A resolution
failure afterwards therefore indicates a revoked or rotated credential.

Per-tenant secrets live in `ChannelAccount.credentials` and are never returned by
the API. Environment holds only app-level Meta settings (app secret, webhook
verify token, API version) and the platform's default Twilio account, which
remains available as a fallback for Twilio accounts that store no credentials of
their own.

Those credentials are encrypted at rest with AES-256-GCM under
`CREDENTIALS_ENCRYPTION_KEY`, stored as a versioned envelope in the existing JSON
column. Decryption happens inside `resolveMessagingProvider` so every send path is
covered by construction rather than by each caller remembering to decrypt.
Registering a channel refuses to store credentials when no key is configured,
rather than silently persisting plaintext. Values that are not envelopes pass
through unchanged, so rows written before encryption keep working.

`SendTemplateInput` carries a `TemplateRef` (`contentSid`, `name`, `language`)
instead of a bare `contentSid`, so a single stored template can be addressed by
either provider.

## Consequences

Tenants can onboard their own WABA without a deployment change, and a
misconfigured tenant fails loudly and in isolation rather than degrading another
tenant's identity. The platform must store and eventually rotate per-tenant
secrets, and Meta webhooks must verify the app-level `X-Hub-Signature-256` over
the raw request body before any tenant is derived from the payload.

Template submission remains Twilio-only; Meta templates must be registered in the
provider console, and the submit endpoint returns 400 for Meta accounts.

## Alternatives considered

Falling back to the platform default provider when tenant credentials are missing
was rejected: it sends from the wrong business identity, and the tenant's template
cannot be addressed through another account, so the send fails regardless.

A per-deployment `MESSAGING_PROVIDER` switch was rejected because it cannot serve
two tenants on different providers from one deployment.
