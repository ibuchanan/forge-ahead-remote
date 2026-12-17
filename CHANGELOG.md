## What's Changed in 1.0.0

- Return generic authentication failures
- Reserve 502 for JWKS retrieval failures
- Read the API base URL from the verified FIT
- Redact forwarded OAuth tokens
- Add an opt-in FIT replay check
- Allow-list Forge environments and installations
- Route Isolated Cloud FITs to trusted JWKS
- Validate Forge trust configuration
- Reuse JWKS key stores across requests
- Require time-bound FIT claims
- Derive user identity from FIT principal
- Derive tenant from FIT Cloud ID
- Accept ForgeLogger in the remote adapter
- VULN-2500616 Bind FITs to a trusted app ID
- NONE Document agent verification commands

**Full Changelog**: https://github.com/ibuchanan/forge-ahead-remote/compare/v0.4.0...v1.0.0

## Unreleased

- **Breaking:** HTTP authentication rejections now return a generic `401`
  body. Log the original validator problem with `createRemoteAuthRejectedRecord`
  to diagnose the specific reason. `500` and `502` responses are unchanged.

- Use `getForgeApiBaseUrl` with each invocation's verified FIT to migrate to
  `app.tenantApiBaseUrl`. Forge will make `app.apiBaseUrl` return the tenant URL
  on June 15, 2027; retirement will be announced separately. Do not cache or
  reconstruct the URL.

- **Breaking:** FIT verification always checks the `forge/invocation-token`
  issuer; remove the `issuer` option. Configure audiences as full Forge app IDs
  (`ari:cloud:ecosystem::app/<uuid>`). Use HTTPS for remote JWKS URLs; opt in
  explicitly with `allowInsecureJwksUrl: true` only for non-production HTTP.

## What's Changed in 0.4.0

- NONE Remove completed implementation specs
- NONE Add Forge Remote Fastify adapter
- NONE Add remote health checks feature spec
- NONE Remove obsolete vendored reference specs and submodules
- NONE Explain A2A and Forge Remote boundaries

**Full Changelog**: https://github.com/ibuchanan/forge-ahead-remote/compare/v0.3.0...v0.4.0

## What's Changed in 0.3.0

- NONE Add record logger adapter
- NONE Add A2A lifecycle records
- NONE Add pure logging subpath

**Full Changelog**: https://github.com/ibuchanan/forge-ahead-remote/compare/v0.2.0...v0.3.0

## What's Changed in 0.2.0

- Configure git-cliff for conventional commits and version bumping
- NONE Ship CommonJS builds and add pack:check
- NONE Align A2A types with @a2a-js/sdk and add Forge Express adapters
- NONE Handle optional status in toHttpAuthFailureResponse
- NONE Set up lefthook
- NONE Deduplicate working signal mapping
- NONE Allow start signal summaries
- NONE Document remote logging design
- NONE Add Diataxis documentation set
- NONE Reconcile future-work tickets with tickets 17-24
- NONE Mark tickets 17-24 and roadmap themes 1-2 done
- NONE Fix import order in expected-claims.ts
- NONE Decompose a2a subpath and dedupe JSON-RPC envelope
- NONE Add Rovo Agent Connector Formatting
- NONE Add Rovo subpath method narrowing
- NONE Add A2A JSON-RPC envelope helpers
- NONE Add Remote Agent Signal Mapping
- NONE Add zod-backed A2A stream validation
- NONE Add A2A subpath contract layer
- NONE Add Remote Invocation Contract presets
- NONE Add invocation subpath contract builder
- NONE Plan Remote Invocation Contract and A2A layers
- NONE Deepen remote context builder
- NONE Remove completed extraction spec and tickets
- NONE Add Forge Remote capability roadmap
- NONE Classify unsigned tokens as auth rejections
- NONE Add missing package.json export conventions
- NONE Ignore specs directory
- NONE Deepen remote auth policies
- NONE Move migration notes out of root docs
- NONE Document extraction proof and migration path
- NONE Lock the public API and dependency boundaries
- NONE Ship Forge Remote request validation
- NONE Deflake tampered-signature verification tests
- NONE Ship the Auth Header Validator
- NONE Ship the root verification shell
- NONE Ship the pure Forge Remote Context core
- NONE Ship the pure JWT core

**Full Changelog**: https://github.com/ibuchanan/forge-ahead-remote/compare/v0.1.0...v0.2.0
