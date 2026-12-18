# Forge Remote capabilities: current state

This document records what `@forge-ahead/remote` does today and the boundaries
it holds. It describes the repository as it is, not as it is planned to be.
Planned work is tracked as tickets outside this document; when a ticket lands,
update the relevant section here in the same change.

For exports and signatures, the [Public API Reference](../docs/reference/public-api.md)
is authoritative. For terminology, see [`CONTEXT.md`](../CONTEXT.md). For the
reasons behind a boundary, see [`docs/adr/`](../docs/adr/).

## Shipped capabilities

### Authentication

- Verifies Forge Invocation Tokens against Atlassian's JWKS and returns a
  framework-neutral Forge Remote Context.
- Binds a verified token to a trusted app ID taken from configuration, never from
  a token claim, and requires time-bound claims.
- Validates Forge trust configuration, can allow-list Forge environments and
  installations, and offers an opt-in replay check.
- Routes Isolated Cloud tokens to trusted JWKS sources.
- Distinguishes authentication rejections from verification infrastructure
  failures. Every request-boundary validator (`validateAuthHeader`,
  `validateForgeRemoteRequest`, and the prepared validator) returns the same
  Remote Authentication Failure, whose caller-safe response uses a generic `401`
  body for rejections and reserves `502` for JWKS retrieval failures; there is no
  separate HTTP mapping step.
- Prepares a Forge Remote request validator once from verification options,
  rejecting invalid trust configuration at creation. Per request it reads a
  framework-neutral header record (case-insensitive, configurable
  forwarded-token header names) and returns the Forge Remote Context with an
  accepted outcome, or a Remote Authentication Failure carrying its named kind,
  diagnostic Problem Details, caller-safe HTTP response, and an outcome. Failure
  outcomes name the kind and cover `401`, `502`, and unexpected `500` failures.
- Treats forwarded OAuth tokens as opaque values with a kind (system or user).

### Request context

- Builds a Forge Remote Context from a verified token plus optional forwarded
  tokens, without retaining raw request headers.
- Reads the API base URL from the verified token, preferring the tenant URL over
  the legacy URL.
- Extracts a cloud ID from a bare UUID or a legacy Jira site ARI.

### Invocation contracts

- Declares Remote Invocation Contracts with presets for Custom UI, backend
  function, async event, scheduled trigger, and external invocations.
- Validates incoming authentication and forwarded-token requirements only,
  returning Problem Details results and narrowed matches.

### Remote-agent helpers

- The `a2a` subpath carries task-state, stream-response, signal-mapping, and
  JSON-RPC envelope helpers over `@a2a-js/sdk` types. JSON-RPC IDs are strings
  or numbers.
- The `rovo` subpath narrows Rovo connector requests and formats task
  responses. It recognizes the SDK 1.x JSON-RPC `SendMessage` and
  `SendStreamingMessage` methods and preserves the slash-style methods
  `message/send`, `tasks/get`, `tasks/cancel`, and `tasks/resubscribe`.

### Logging

- The `logging` subpath builds whitelist-only structured records, including
  authentication accepted and rejected records. It writes to no sink and does
  not depend on a logging library.

### Framework adapters

- The `express` subpath provides FIT validation middleware plus an A2A user
  builder and call-context builder.
- The `fastify` subpath provides a FIT validation hook.
- Both adapters prepare the Forge Remote request validator at setup and only
  translate its result. Their optional authentication outcome observer reports
  exactly one outcome per request: acceptance, or a classified 401, 502, or
  unexpected 500 failure that names the failure kind, without exposing request
  data or changing the response.

## Not present today

These capabilities do not exist in the package, and nothing here should be
assumed to:

- A health-check subpath: no report types, monitor, readiness cache, or
  `/livez` and `/readyz` routes.
- A typed accessor that returns verified context from an A2A user.
- A JSON-RPC error envelope with a null ID, which is what a parse-error reply
  needs.
- A Jira polling presentation helper for task-status updates.
- Product API access with forwarded tokens, system-token lifecycle handling,
  and Forge storage or secrets helpers.

## Boundaries that hold

- The core is Sans-IO and framework-neutral. Framework adapters live only in
  their dedicated subpaths, and the core pulls in no framework types.
- Public entrypoints stay narrow. The import rules for each subpath are in
  [`DEVELOPMENT.md`](../DEVELOPMENT.md) and enforced by package-boundary tests.
- Forwarded tokens stay opaque to authentication. Nothing decodes or trusts
  their claims.
- The library owns no concrete logger, log retention, request-body logging, SSE
  transport writer, or generic A2A server framework.
- The library owns no classic Forge function, webtrigger, or event helpers, and
  no user-facing A2A task orchestration.
- Forge manifest `baseUrl` and `inScopeEUD` configuration are out of scope.
