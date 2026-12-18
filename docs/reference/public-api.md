# Public API Reference

<!-- markdownlint-disable MD013 -->

## Package

| Field                      | Value                                                                                                |
| -------------------------- | ---------------------------------------------------------------------------------------------------- |
| Package name               | `@forge-ahead/remote`                                                                                |
| Module format              | ESM + CommonJS                                                                                       |
| Node version               | `>=22`                                                                                               |
| Runtime dependencies       | `@forge-ahead/errors`, `@a2a-js/sdk`, `jose`, `zod`                                                  |
| Optional peer dependencies | `express` (used by `@forge-ahead/remote/express`), `fastify` (used by `@forge-ahead/remote/fastify`) |
| Build output               | `dist/*.mjs`, `dist/*.cjs`, `dist/*.d.mts`, `dist/*.d.cts`                                           |

## Entrypoints

| Entrypoint                       | Source              | Description                                                                                        |
| -------------------------------- | ------------------- | -------------------------------------------------------------------------------------------------- |
| `@forge-ahead/remote`            | `src/index.ts`      | Root verification, JWT, and context exports.                                                       |
| `@forge-ahead/remote/jwt`        | `src/jwt.ts`        | Pure JWT parsing and inspection helpers.                                                           |
| `@forge-ahead/remote/context`    | `src/context.ts`    | Pure Forge Remote context types and builder.                                                       |
| `@forge-ahead/remote/invocation` | `src/invocation.ts` | Remote Invocation Contract types, presets, and validation.                                         |
| `@forge-ahead/remote/health`     | `src/health.ts`     | Framework-neutral liveness and readiness reports.                                                  |
| `@forge-ahead/remote/a2a`        | `src/a2a/index.ts`  | Re-exports `@a2a-js/sdk` A2A types plus legacy task-state helpers and JSON-RPC envelope helpers.   |
| `@forge-ahead/remote/logging`    | `src/logging.ts`    | Pure, whitelist-only Forge Remote log-record builders; it does not write to a log sink.            |
| `@forge-ahead/remote/rovo`       | `src/rovo.ts`       | Rovo/Jira remote-agent connector request validation and formatting using `@a2a-js/sdk` task types. |
| `@forge-ahead/remote/express`    | `src/express.ts`    | FIT validation middleware, A2A `UserBuilder`, and `ServerCallContextBuilder` for Express.          |
| `@forge-ahead/remote/fastify`    | `src/fastify.ts`    | FIT validation `onRequest` hook for Fastify.                                                       |

## Root Exports

| Export                                       | Kind     | Description                                                                                                                 |
| -------------------------------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------- |
| `ATLASSIAN_FORGE_JWKS_URL`                   | constant | Default Atlassian Forge JWKS URL.                                                                                           |
| `createJwksKeyStore(options?)`               | function | Creates a `jose` remote JWK set resolver.                                                                                   |
| `verifyJwt(options)`                         | function | Verifies an `RS256` JWT with `jose.jwtVerify`.                                                                              |
| `verifyAndParseJwt(options)`                 | function | Verifies an `RS256` JWT and returns its payload.                                                                            |
| `createForgeRemoteRequestValidator(options)` | function | Prepares a Request-Boundary Validator; throws a `TypeError` for invalid trust configuration.                                |
| `validateAuthHeader(input)`                  | function | Validates a Bearer Forge Invocation Token; returns the verified payload or a `RemoteAuthenticationFailure`.                 |
| `validateForgeRemoteRequest(input)`          | function | One-shot wrapper: creates a validator and calls it once; returns a `ForgeRemoteContext` or a `RemoteAuthenticationFailure`. |
| `buildForgeRemoteContext(input)`             | function | Builds a `ForgeRemoteContext` from already verified values.                                                                 |
| `parseJwt(jwt)`                              | function | Parses a three-part JWT without verifying it.                                                                               |
| `getKeyIdFromToken(jwt)`                     | function | Returns the JWT header `kid` when it is a string.                                                                           |
| `extractCloudId(value)`                      | function | Returns a bare Cloud ID UUID or extracts one from a legacy Jira site ARI.                                                   |
| `getForgeApiBaseUrl(fit)`                    | function | Reads the opaque product API base URL from the current verified FIT.                                                        |
| `isJwtExpired(jwt, nowEpochSeconds)`         | function | Returns `true` when the JWT `exp` claim is numeric and expired.                                                             |
| `JwtParseError`                              | class    | Error thrown by malformed JWT parsing.                                                                                      |

## Root Types

| Type                                 | Description                                                                                    |
| ------------------------------------ | ---------------------------------------------------------------------------------------------- |
| `CreateJwksKeyStoreOptions`          | Optional JWKS URL and non-production HTTP opt-in.                                              |
| `VerifyJwtOptions`                   | Token, Forge app ID, and optional JWKS inputs.                                                 |
| `ValidateAuthHeaderOptions`          | Verification options for Authorization header validation.                                      |
| `ValidateAuthHeaderInput`            | Authorization header plus validation options.                                                  |
| `ForgeRemoteRequestValidatorOptions` | Verification Options plus optional `systemTokenHeader` and `userTokenHeader`.                  |
| `ForgeRemoteRequestValidator`        | `(headers) => Promise<Result<AuthenticatedForgeRemoteRequest, RemoteAuthenticationFailure>>`.  |
| `ForgeRemoteRequestHeaderRecord`     | `Readonly<Record<string, string \| readonly string[] \| undefined>>`; read case-insensitively. |
| `AuthenticatedForgeRemoteRequest`    | `{ context: ForgeRemoteContext; outcome: { event: "remote.auth.accepted" } }`.                 |
| `ValidateForgeRemoteRequestInput`    | `headers: ForgeRemoteRequestHeaderRecord` plus `ForgeRemoteRequestValidatorOptions`.           |
| `RemoteAuthenticationFailure`        | Failure `kind`, diagnostic `problem`, safe `response`, and `outcome`.                          |
| `RemoteAuthenticationFailureKind`    | Union of the [failure kinds](#authentication-failures).                                        |
| `RemoteAuthenticationOutcome`        | `{ event: "remote.auth.accepted" }` or a `RemoteAuthenticationFailureOutcome`.                 |
| `RemoteAuthenticationFailureOutcome` | Rejected `event` with `reason`, `status`, and `failure` kind; no request data.                 |
| `OnAuthOutcome`                      | Receives a `RemoteAuthenticationOutcome`; returns `void` or `Promise<void>`.                   |
| `ForgeInvocationTokenPayload`        | Permissive Forge Invocation Token payload.                                                     |
| `ForgeRemoteContext`                 | Verified FIT payload, verification metadata, and forwarded tokens.                             |
| `ForgeRemoteContextVerification`     | Audience and optional issuer used for verification.                                            |
| `ForgeRemoteContextForwardedTokens`  | Optional system and user forwarded token values.                                               |
| `ForwardedForgeToken`                | Forwarded token object with `kind` and `token`.                                                |
| `ForwardedForgeTokenKind`            | `"system"` or `"user"`.                                                                        |
| `BuildForgeRemoteContextInput`       | Input for `buildForgeRemoteContext`.                                                           |
| `JwtHeader`                          | Permissive JWT header object.                                                                  |
| `JwtPayload`                         | Permissive JWT payload object.                                                                 |
| `JwtToken`                           | Parsed JWT header, payload, and signature.                                                     |

## Validating Forge Remote requests

`createForgeRemoteRequestValidator(options)` prepares a Request-Boundary
Validator from [Verification Options](#verification-options). Create it once,
for example at startup: it throws a `TypeError` for invalid trust configuration.
Call the returned function once per request with the framework's headers:

```ts
const validate = createForgeRemoteRequestValidator({ audience: trustedAppId });

const result = await validate(request.headers);
if (result.isErr()) {
  const failure = result.error; // RemoteAuthenticationFailure
  return send(failure.response.status, failure.response.body);
}
const { context } = result.value; // AuthenticatedForgeRemoteRequest
```

The headers are a `ForgeRemoteRequestHeaderRecord`. Names are matched
case-insensitively, and the first of repeated values is used. Node, Express,
and Fastify `headers` objects work as-is; for Fetch `Headers`, pass
`Object.fromEntries(headers)`. The validator reads `authorization` and the
forwarded token headers `x-forge-oauth-system` and `x-forge-oauth-user`, or
the names given by `systemTokenHeader` and `userTokenHeader`. On success,
`result.value` is `{ context, outcome: { event: "remote.auth.accepted" } }`.
On failure, `result.error` is a [`RemoteAuthenticationFailure`](#authentication-failures).

`validateForgeRemoteRequest({ headers, ...options })` is a one-shot wrapper: it
creates a validator and calls it once. It returns the bare `ForgeRemoteContext`
on success and a `RemoteAuthenticationFailure` on failure, and throws a
`TypeError` for invalid trust configuration when called. Prefer the prepared
validator on hot paths. `validateAuthHeader({ authorization, ...options })`
checks only the Authorization header: it returns the verified FIT payload,
without an outcome, or a `RemoteAuthenticationFailure`.

## Reading the Atlassian product API base URL

Import `getForgeApiBaseUrl` from `@forge-ahead/remote/context` or the root
entrypoint. Call `getForgeApiBaseUrl(context.fit)` after validating each
invocation. It returns `app.tenantApiBaseUrl` unchanged, falling back to
`app.apiBaseUrl` and then `app.apiBaseURL` when the tenant URL is unavailable.
If none of those claims provides an API base URL, it returns `undefined`;
skip the outbound API call rather than using a default host.

Treat the base URL as opaque: append only the product API endpoint path.
Do not cache it, normalize it, or reconstruct it from a site hostname or cloud
ID. Migrate to the tenant URL by **June 15, 2027**. On that date the legacy
claim starts returning the same URL as the tenant claim; Forge will announce
full retirement separately. See [Forge Remote essentials](https://developer.atlassian.com/platform/forge/remote/essentials/#the-forge-invocation-token--fit-)
and the [Forge changelog](https://developer.atlassian.com/platform/forge/changelog/).

## Reading forwarded OAuth tokens

Read `context.forwardedTokens?.system?.token` or
`context.forwardedTokens?.user?.token` directly when building an outbound
Authorization header. Never log the extracted value or the header.

For token objects built by this package, `JSON.stringify` and Node's default
inspection show `[REDACTED]` instead of the raw token. The `token` property
is read-only and non-enumerable: spreading an individual token object or
copying it with `Object.assign` no longer copies the value. Migrate those
call sites to direct access at the point of use; existing direct reads still
work. For logging, prefer the safe records from `@forge-ahead/remote/logging`
rather than logging the entire context.

## Verification Options

| Option                 | Type                               | Default                             | Description                                            |
| ---------------------- | ---------------------------------- | ----------------------------------- | ------------------------------------------------------ |
| `token`                | `string`                           | Required                            | JWT string to verify.                                  |
| `audience`             | `string`                           | Required for low-level verification | Full Forge app ID (`ari:cloud:ecosystem::app/<uuid>`). |
| `jwks`                 | `jose.JWTVerifyGetKey`             | `undefined`                         | Injected key resolver.                                 |
| `jwksUrl`              | `string \| URL`                    | `ATLASSIAN_FORGE_JWKS_URL`          | HTTPS JWKS URL used when `jwks` is absent.             |
| `allowInsecureJwksUrl` | `boolean`                          | `false`                             | Allow plain HTTP for non-production key sets only.     |
| `deriveAudience`       | `(payload) => string \| undefined` | `undefined`                         | Look up app ID in trusted configuration.               |
| `maxTokenAge`          | `number`                           | `25`                                | Maximum age in seconds from `iat`.                     |
| `systemTokenHeader`    | `string`                           | `x-forge-oauth-system`              | Forwarded system-token header (request validators).    |
| `userTokenHeader`      | `string`                           | `x-forge-oauth-user`                | Forwarded user-token header (request validators).      |

Remote verification [shares key stores by URL](../explanation/fit-jwt-verification.md#how-forges-public-key-is-selected) when `jwks` is omitted.

Request-boundary validators require a trusted app ID from `audience` or, if
omitted, `deriveAudience`. Both JWT `aud` and verified `app.id` must match that
ID. Use the complete app ARI with a hyphenated UUID and no surrounding whitespace.
`createForgeRemoteRequestValidator` and the adapters throw a `TypeError` on
invalid explicit configuration at creation. `validateAuthHeader` and
`validateForgeRemoteRequest` throw it when called, before parsing the token; invalid IDs returned
by `deriveAudience` are configuration errors when the lookup runs. No trusted
configuration match still means 401, not a token-derived fallback. See
[App binding required by Forge](../explanation/fit-jwt-verification.md#app-binding-required-by-forge).

### Environment and installation allow-lists

The request validators (`validateAuthHeader` and `validateForgeRemoteRequest`)
and the Express and Fastify adapters accept two optional settings:

- `allowedEnvironmentTypes`: match `app.environment.type` exactly. For example,
  set `["PRODUCTION"]` to keep development and staging invocations off a
  production remote, even when they share the same app ID.
- `allowedInstallationIds`: match the complete `app.installationId` exactly.
  Use this to serve only specific installations. Update the list when an
  approved installation is reinstalled, since Forge can assign a new ID.

Omitting a list leaves that claim unrestricted; an empty list denies all
invocations. When both lists are set, both must match. These checks run after
signature verification. A missing, non-string, or unlisted claim for a
configured list returns a 401 `forge-environment-not-allowed` or
`forge-installation-not-allowed` failure.

On success, both claims remain available in the verified `context.fit` payload
at the paths above, including when neither list is set. The payload is
permissive, so narrow these values before applying your own policy. The
low-level `verifyJwt` and `verifyAndParseJwt` helpers do not apply these lists.

### Replay detection

For single-use FITs, pass `checkReplay(jti, expiresAt)` to either request
validator or the Express or Fastify adapter. The callback runs only after FIT
verification and the configured app, environment, and installation checks.
`expiresAt` is the verified JWT `exp` in Unix seconds, not milliseconds.

Atomically check and record the `jti` in a store shared by all instances serving
that app, retaining it until `expiresAt`. Return `true` for first use or `false`
for reuse, synchronously or asynchronously. Reuse, or a verified FIT without a
usable `jti` or `exp`, returns a 401 `replayed-forge-invocation-token` failure.
A throw or rejected promise fails closed with a 500
`unexpected-verification-failure`; callback errors are not sent to clients. If the callback is
omitted, no replay check is performed. The library owns no replay storage,
and the low-level JWT helpers do not call the hook.

### Isolated Cloud JWKS

The request validators and the Express and Fastify adapters accept an
`isolatedCloud` option alongside the Commercial JWKS configuration:

```ts
isolatedCloud: {
  jwksUrlTemplate: "https://jwks.{IC_LABEL}.example.com/keys.json",
  allowedLabels: ["north_1-a"],
}
```

Use the template supplied during Isolated Cloud onboarding and list only the
labels the deployment trusts. A FIT without `icLabel` uses the Commercial key
resolver (`jwks`, `jwksUrl`, or the Atlassian default). A FIT with `icLabel`
must contain a string matching `^[a-z0-9_-]{1,50}$` and appear in `allowedLabels`.
Otherwise validation returns 401 without requesting any JWKS, even when
`isolatedCloud` is omitted. There is no Commercial fallback. The selected key
store is cached by resolved URL; the FIT still has to pass signature and claim
verification. The low-level `verifyJwt` and `verifyAndParseJwt` APIs continue to
use the resolver or URL explicitly given to them.

## JWT Verification Policy

| Subject                                  | Specification                                                                                                                                         |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Accepted JWS algorithm                   | `RS256` only.                                                                                                                                         |
| `RS256` meaning                          | RSASSA-PKCS1-v1_5 using SHA-256.                                                                                                                      |
| Request-boundary protected-header fields | `validateAuthHeader` and `validateForgeRemoteRequest` require `alg: "RS256"` and a non-empty `kid`.                                                   |
| JWKS selection                           | The injected or remote `jose` JWK set resolves a public RSA verification key using the protected header, including `alg` and `kid`.                   |
| Signature verification                   | `jose.jwtVerify` verifies the signature before it returns a payload.                                                                                  |
| Claim verification                       | JOSE checks audience, the fixed `forge/invocation-token` issuer, required `exp`, `iat`, `nbf`, and `jti`, and the age limit. Clock tolerance is zero. |
| Unverified data                          | `deriveAudience` receives decoded, unverified FIT payload data only to select verification parameters. It is not trusted context.                     |
| Isolated Cloud JWKS routing              | Request validators select an Isolated Cloud JWKS URL only for a valid, allowlisted `icLabel`. This does not change the RS256 policy.                  |

## Forge Remote Sources

| Source                                                                                                                  | Relevant subject                                                                                                      |
| ----------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| [Forge Remote invocation contract](https://developer.atlassian.com/platform/forge/forge-remote-invocation-contract/)    | FIT Bearer Authorization header, remote request contract, and `401` for JWT validation failure.                       |
| [Forge Remote essentials: verifying remote requests](https://developer.atlassian.com/platform/forge/remote/essentials/) | Forge JWKS, Application ID audience, `forge/invocation-token` issuer example, and remote verification responsibility. |
| [Calling Atlassian app APIs from a remote](https://developer.atlassian.com/platform/forge/remote/calling-product-apis/) | Verified FIT context, `app.apiBaseUrl`, and forwarded OAuth-token use.                                                |
| [Bridge `requestRemote`](https://developer.atlassian.com/platform/forge/apis-reference/ui-api-bridge/requestRemote/)    | FIT caching and automatic refresh behavior for `requestRemote` callers.                                               |

## JWT and JWS Standards

| Source                                                                                                         | Relevant subject                                                                 |
| -------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| [RFC 7515: JSON Web Signature](https://www.rfc-editor.org/rfc/rfc7515)                                         | JWS protected headers, including `alg` and `kid`, and signature verification.    |
| [RFC 7518 §3.3: JSON Web Algorithms](https://www.rfc-editor.org/rfc/rfc7518#section-3.3)                       | `RS256` as RSA PKCS#1 v1.5 using SHA-256.                                        |
| [RFC 7519: JSON Web Token](https://www.rfc-editor.org/rfc/rfc7519)                                             | JWT compact serialization and registered claims such as `aud`, `iss`, and `exp`. |
| [RFC 8725 §3.1: JWT Best Current Practices](https://www.rfc-editor.org/rfc/rfc8725#section-3.1)                | Explicit algorithm verification and algorithm-confusion prevention.              |
| [`jose` `jwtVerify`](https://github.com/panva/jose/blob/main/docs/jwt/verify/functions/jwtVerify.md)           | The verifier used by this package.                                               |
| [`jose` remote JWKS](https://github.com/panva/jose/blob/main/docs/jwks/remote/functions/createRemoteJWKSet.md) | Remote JWKS key resolution.                                                      |

## Authentication Failures

Every Request-Boundary Validator (`createForgeRemoteRequestValidator`,
`validateForgeRemoteRequest`, and `validateAuthHeader`) returns a
`RemoteAuthenticationFailure` on its error side, and the Express middleware and
Fastify hook use the same value. It is the single description of why
authentication did not succeed:

| Field      | Type                                                  | Description                                                                            |
| ---------- | ----------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `kind`     | `RemoteAuthenticationFailureKind`                     | Stable failure name; branch on this, not on message text.                              |
| `problem`  | `ProblemDetails`                                      | Diagnostic Problem Details with the specific `detail`. Log it; never send it.          |
| `response` | `{ status: 401 \| 500 \| 502; body: ProblemDetails }` | HTTP Auth Failure Mapping. Safe to send; every `401` shares one generic body.          |
| `outcome`  | `RemoteAuthenticationFailureOutcome`                  | The [Remote Authentication Outcome](#remote-authentication-outcomes) for this failure. |

Send only `failure.response`. Every `401` body has title `Unauthorized` and
detail `Forge Remote authentication failed`; `500` and `502` bodies are the
corresponding generic Problem Details. To diagnose, pass `failure.problem` to
`createRemoteAuthRejectedRecord` and emit the record with your application
logger; its `problem.detail` retains the specific reason below. See
[Debug Forge Invocation Token Validation](../how-to-guides/debug-forge-invocation-token-validation.md)
and [ADR 0055](../adr/0055-request-boundary-validators-return-remote-authentication-failures.md).

| `kind`                                         | Status | Outcome `reason`           | Diagnostic `problem.detail`                                    | When                                                                    |
| ---------------------------------------------- | ------ | -------------------------- | -------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `missing-or-malformed-authorization`           | `401`  | `authentication-rejected`  | `Missing or malformed Authorization header`                    | No `Authorization: Bearer <token>` header.                              |
| `malformed-forge-invocation-token`             | `401`  | `authentication-rejected`  | `Forge Invocation Token is not a well-formed JWT`              | The token is not a parseable compact JWT.                               |
| `unsupported-forge-invocation-token-algorithm` | `401`  | `authentication-rejected`  | `Forge Invocation Token uses an unsupported signing algorithm` | Header `alg` is not `RS256`.                                            |
| `missing-forge-invocation-token-key-id`        | `401`  | `authentication-rejected`  | `Forge Invocation Token is missing a key ID`                   | Header `kid` is missing or empty.                                       |
| `missing-expected-audience`                    | `401`  | `authentication-rejected`  | `Unable to determine the expected audience`                    | Neither `audience` nor `deriveAudience` supplies a trusted app ID.      |
| `isolated-cloud-label-not-allowed`             | `401`  | `authentication-rejected`  | `Forge Invocation Token Isolated Cloud label is not allowed`   | `icLabel` is invalid or not in `isolatedCloud.allowedLabels`.           |
| `unknown-forge-invocation-token-key`           | `401`  | `authentication-rejected`  | `Forge Invocation Token signing key is unknown`                | No JWKS key matches the token.                                          |
| `invalid-forge-invocation-token-signature`     | `401`  | `authentication-rejected`  | `Forge Invocation Token signature is invalid`                  | Signature verification failed.                                          |
| `expired-forge-invocation-token`               | `401`  | `authentication-rejected`  | `Forge Invocation Token has expired`                           | `exp` has passed.                                                       |
| `forbidden-forge-invocation-token-claims`      | `401`  | `authentication-rejected`  | `Forge Invocation Token claims are not permitted`              | Another JOSE claim check failed, for example the issuer.                |
| `untrusted-forge-app`                          | `401`  | `authentication-rejected`  | `Forge Invocation Token was issued for a different Forge app`  | `aud` or `app.id` names another app.                                    |
| `forge-environment-not-allowed`                | `401`  | `authentication-rejected`  | `Forge Invocation Token environment is not allowed`            | `app.environment.type` is not in `allowedEnvironmentTypes`.             |
| `forge-installation-not-allowed`               | `401`  | `authentication-rejected`  | `Forge Invocation Token installation is not allowed`           | `app.installationId` is not in `allowedInstallationIds`.                |
| `replayed-forge-invocation-token`              | `401`  | `authentication-rejected`  | `Forge Invocation Token failed the replay check`               | `checkReplay` reported reuse, or `jti`/`exp` is missing when it is set. |
| `forge-invocation-token-rejected`              | `401`  | `authentication-rejected`  | `Forge Invocation Token verification failed`                   | Any other token rejection.                                              |
| `verification-infrastructure-failure`          | `502`  | `verification-unavailable` | `Forge Invocation Token verification could not complete`       | JWKS retrieval failed (network, timeout, or invalid response).          |
| `unexpected-verification-failure`              | `500`  | `verification-failed`      | `Forge Invocation Token verification failed unexpectedly`      | Any other error, including a throwing `checkReplay` callback.           |

For an injected `jwks` resolver, use JOSE's `JWKSTimeout` or `JWKSInvalid`
when applicable. Untyped resolver failures return `500`, not `502`; the
built-in `createJwksKeyStore` identifies network and HTTP response failures
at the fetch boundary. Use application-owned logging to diagnose `500`s.

### Remote Authentication Outcomes

A `RemoteAuthenticationOutcome` is the observer-safe summary of how
authenticating one request ended. It is `{ event: "remote.auth.accepted" }` or
a `RemoteAuthenticationFailureOutcome`:

| Field     | Value                                                                                 |
| --------- | ------------------------------------------------------------------------------------- |
| `event`   | `"remote.auth.rejected"`                                                              |
| `reason`  | `"authentication-rejected"`, `"verification-unavailable"`, or `"verification-failed"` |
| `status`  | `401`, `502`, or `500`, matching `reason`                                             |
| `failure` | The `RemoteAuthenticationFailureKind`                                                 |

Outcomes never carry request data, claims, tokens, or exception messages. See
[ADR 0056](../adr/0056-every-forge-remote-request-has-one-authentication-outcome.md).

## Invocation Exports

| Export                                                | Kind     | Description                                                                                                              |
| ----------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------ |
| `RemoteInvocationAuthentication`                      | type     | `"forge-invocation-token"` or `"caller-owned"`.                                                                          |
| `RemoteInvocationContractForwardedTokenRequirements`  | type     | Optional system and user forwarded-token requirements.                                                                   |
| `RemoteInvocationContractAcknowledgement`             | type     | Expected acknowledgement status and description metadata.                                                                |
| `DefineRemoteInvocationContractInput`                 | type     | Input shape for contract creation.                                                                                       |
| `RemoteInvocationContract`                            | type     | Named authentication, forwarded-token, acknowledgement, and external-invocation metadata.                                |
| `RemoteInvocationContractMatch`                       | type     | Successful contract validation result with context, contract, and forwarded tokens.                                      |
| `defineRemoteInvocationContract(input)`               | function | Creates a `RemoteInvocationContract`.                                                                                    |
| `validateRemoteInvocationContract(context, contract)` | function | Checks forwarded-token requirements and returns a contract match or Problem Details.                                     |
| `customUiInvocation`                                  | preset   | Requires Forge Invocation Token authentication plus system and user forwarded tokens.                                    |
| `backendFunctionInvocation`                           | preset   | Requires Forge Invocation Token authentication plus a system forwarded token.                                            |
| `asyncEventInvocation`                                | preset   | Requires Forge Invocation Token authentication plus a system forwarded token and carries `202` acknowledgement metadata. |
| `scheduledTriggerInvocation`                          | preset   | Requires Forge Invocation Token authentication plus a system forwarded token.                                            |
| `externalRemoteInvocation`                            | preset   | Uses caller-owned authentication and marks installation ID plus system-token rehydration metadata.                       |

## Health Exports

Import `defineHealthCheck`, `createHealthMonitor`, and `runHealthMonitor` from
`@forge-ahead/remote/health`. Register each async check with a unique, public-safe
name and `mode: ["live"]`, `mode: ["ready"]`, or both. Pass the checks, `appVersion`,
`environment`, and optionally a pre-anonymized `siteHash` to the monitor. Call
`runHealthMonitor(monitor, { mode: "ready" })` or use `"live"` for liveness.

Checks in the requested mode run concurrently. A check's `timeoutMs` overrides
`defaultTimeoutMs` (1,000 ms if unset). On timeout, the monitor reports `fail` and
aborts the check's signal; the check must honor the signal to stop its own I/O.
Thrown or rejected checks report a generic error without copying the exception.

Set `readinessTtlMs` to a positive number to reuse a readiness report for that
many milliseconds after checks finish. The cache belongs to one monitor instance
in one process; it is not shared storage. By default, or with a TTL of `0`, completed
reports are not cached. Use `runHealthMonitor(monitor, { mode: "ready", force: true })`
to bypass a cached report. Readiness probes that need a refresh share the same
in-flight run, even when forced. Liveness always runs independently. Inject
`now: () => epochMilliseconds` to control cache expiry and report timestamps in tests.

The `SystemHealthReport` contains the configured metadata, an ISO timestamp,
checks keyed by name, and the worst `HealthStatus`: `fail` over `warn` over `pass`.
An empty report is `pass`. Each `ComponentHealth` contains a name, status, and
latency in milliseconds, with optional `error` and JSON-safe `details`. Use only
public-safe check results and metadata: the monitor does not scrub caller-supplied
values. It never reads FIT claims or request data and does not serve HTTP.

`toHealthHttpResponse(report)` returns `{ status, body }` without sending a
response. `pass` and `warn` map to HTTP `200`; `fail` maps to HTTP `503`.
The body is the full `SystemHealthReport`, including any degradation details.

## Logging Exports

`@forge-ahead/remote/logging` creates structured values only. It never selects or writes to a logging sink.

| Export                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Kind     | Description                                                                                                        |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------- | ------------------------------------------------------------------------------------------------------------------ |
| `summarizeRemoteContext(context)`                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | function | Creates a whitelist-only context summary with verification, safe FIT identity fields, and token-presence booleans. |
| `summarizeProblem(problem)`                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | function | Keeps only standard Problem Details fields.                                                                        |
| `createRemoteAuthAcceptedRecord(input)`                                                                                                                                                                                                                                                                                                                                                                                                                                                                | function | Creates a `remote.auth.accepted` record.                                                                           |
| `createRemoteAuthRejectedRecord(input)`                                                                                                                                                                                                                                                                                                                                                                                                                                                                | function | Creates a `remote.auth.rejected` record with a safe problem summary.                                               |
| `createRemoteInvocationMatchedRecord(input)`                                                                                                                                                                                                                                                                                                                                                                                                                                                           | function | Creates a `remote.invocation.matched` record.                                                                      |
| `createRemoteInvocationMismatchedRecord(input)`                                                                                                                                                                                                                                                                                                                                                                                                                                                        | function | Creates a `remote.invocation.mismatched` record with a safe problem summary.                                       |
| `createRemoteA2aSignalMappedRecord(input)`                                                                                                                                                                                                                                                                                                                                                                                                                                                             | function | Creates a `remote.a2a.signal.mapped` record without signal content.                                                |
| `createRemoteA2aStreamEncodedRecord(input)`                                                                                                                                                                                                                                                                                                                                                                                                                                                            | function | Creates a `remote.a2a.stream.encoded` record without encoded response content.                                     |
| `createRemoteA2aCompletedRecord(input)`                                                                                                                                                                                                                                                                                                                                                                                                                                                                | function | Creates a `remote.a2a.completed` record for a terminal task state.                                                 |
| `RemoteAuthAcceptedRecordInput`, `RemoteAuthAcceptedRecord`, `RemoteAuthRejectedRecordInput`, `RemoteAuthRejectedRecord`, `RemoteInvocationMatchedRecordInput`, `RemoteInvocationMatchedRecord`, `RemoteInvocationMismatchedRecordInput`, `RemoteInvocationMismatchedRecord`, `RemoteA2aSignalMappedRecordInput`, `RemoteA2aSignalMappedRecord`, `RemoteA2aStreamEncodedRecordInput`, `RemoteA2aStreamEncodedRecord`, `RemoteA2aCompletedRecordInput`, `RemoteA2aCompletedRecord`, `ProblemLogSummary` | types    | Inputs, structured record shapes, and the whitelist-only Problem Details summary.                                  |
| `RemoteLogRecord`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | type     | Union of every safe structured record emitted by this subpath.                                                     |
| `RemoteLogRecordLogger`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | type     | Application-owned logger interface with a method for each log level.                                               |
| `emitRemoteLogRecord(logger, record)`                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | function | Sends a safe structured record to its matching application-owned logger level.                                     |

## A2A Exports

`@forge-ahead/remote/a2a` re-exports the A2A types from `@a2a-js/sdk` so
consumers can use one import for the Forge-specific adapters. Where the local
helpers still exist, they are deprecated and kept only for migration.

| Export                                                           | Kind     | Description                                                         |
| ---------------------------------------------------------------- | -------- | ------------------------------------------------------------------- |
| `TaskState`                                                      | enum     | `@a2a-js/sdk` protobuf task-state enum.                             |
| `Task`, `Message`, `Part`, `Artifact`                            | types    | Re-exported `@a2a-js/sdk` task, message, part, and artifact values. |
| `TaskStatus`, `TaskStatusUpdateEvent`, `TaskArtifactUpdateEvent` | types    | Re-exported `@a2a-js/sdk` status and event values.                  |
| `StreamResponse`                                                 | type     | Re-exported `@a2a-js/sdk` stream response container.                |
| `Role`                                                           | enum     | Re-exported `@a2a-js/sdk` role enum.                                |
| `MessagePart`                                                    | type     | Deprecated alias for `@a2a-js/sdk` `Part`.                          |
| `MappedEvent`                                                    | type     | Provider-neutral signal mapping output.                             |
| `RemoteAgentSignal`                                              | type     | Provider-neutral runtime signal input.                              |
| `JsonRpcRequest`                                                 | type     | JSON-RPC request envelope shape.                                    |
| `JsonRpcResponse`                                                | type     | JSON-RPC response envelope shape.                                   |
| `ACTIVE_TASK_STATES`                                             | constant | Active state list.                                                  |
| `TERMINAL_TASK_STATES`                                           | constant | Terminal state list.                                                |
| `TASK_STATE_TRANSITIONS`                                         | constant | Allowed task-state transition map.                                  |
| `JsonRpcEnvelopeFields`                                          | constant | Shared `jsonrpc` and `id` schema fields.                            |
| `isActiveState(state)`                                           | function | Active-state predicate.                                             |
| `isTerminalState(state)`                                         | function | Terminal-state predicate.                                           |
| `isValidTransition(fromState, toState)`                          | function | Transition predicate.                                               |
| `getAllowedTransitions(state)`                                   | function | Allowed transition lookup.                                          |
| `isValidStreamResponse(response)`                                | function | Shallow stream response shape predicate.                            |
| `mapRemoteAgentSignal(signal)`                                   | function | Maps provider-neutral runtime signals to A2A-visible events.        |
| `createA2aResponseEnvelope(id, result)`                          | function | Creates a JSON-RPC response envelope with `result`.                 |
| `createA2aErrorEnvelope(id, code, message, data?)`               | function | Creates a JSON-RPC response envelope with `error`.                  |
| `isJsonRpcResponse(response)`                                    | function | JSON-RPC response envelope predicate.                               |
| `encodeA2aStreamEnvelope(response)`                              | function | Encodes a JSON-RPC response as an SSE `data:` chunk string.         |

For an unknown response ID, use `createA2aErrorEnvelope(null, -32700, "Parse error")`
for the standard JSON-RPC malformed-JSON reply. `isJsonRpcResponse` accepts `null`
only on error envelopes; request and success IDs must still be strings or
numbers. The application or its HTTP adapter decides whether and when to send
this reply on a parser failure.

## Express Exports

| Export                                  | Kind     | Description                                                         |
| --------------------------------------- | -------- | ------------------------------------------------------------------- |
| `ForgeRemoteRequest`                    | type     | Express `Request` extended with `forgeRemoteContext?`.              |
| `ForgeRemoteAuthMiddlewareOptions`      | type     | FIT validation, token headers, and optional outcome observer.       |
| `forgeRemoteAuthMiddleware(options)`    | function | Express middleware that validates the FIT and attaches the context. |
| `forgeRemoteUserBuilder(req)`           | function | A2A `UserBuilder` that reads the attached context.                  |
| `forgeRemoteServerCallContextBuilder()` | function | Sets the A2A tenant from the authenticated FIT's `context.cloudId`. |

Pass `onAuthOutcome` to observe Express FIT verification without parsing the
HTTP response or re-verifying the token. The callback receives exactly one
[`RemoteAuthenticationOutcome`](#remote-authentication-outcomes) per request:

| `event`                | `reason`                   | `status` |
| ---------------------- | -------------------------- | -------- |
| `remote.auth.accepted` | —                          | —        |
| `remote.auth.rejected` | `authentication-rejected`  | `401`    |
| `remote.auth.rejected` | `verification-unavailable` | `502`    |
| `remote.auth.rejected` | `verification-failed`      | `500`    |

On acceptance the middleware calls the observer after attaching verified
context and before calling `next`. On any failure, including an unexpected
`500`, it calls the observer with `failure.outcome` before sending
`failure.response`. Rejected outcomes name the failure kind in `failure`; no
request data, credentials, claims, or error details are included. The middleware does not await the
observer or propagate a throw or rejected promise from it.

`forgeRemoteUserBuilder` uses the verified FIT's `principal` (the invoking
user's Atlassian account ID) as `userName`. If the principal is absent, empty,
or not a string, `isAuthenticated` is `false` and `userName` is empty. This does
not invalidate the verified Forge invocation or discard its tenant. Require an
authenticated A2A user for operations that act on behalf of a user.

`getForgeRemoteContext(user)` and its return type `ForgeRemoteCallbackContext`
are exported from `@forge-ahead/remote/express`. Use the accessor on
`ServerCallContext.user` to read `cloudId`, `invokerId`, `apiBaseUrl`, and the
original typed forwarded `userToken`. It omits missing fields, prefers the
tenant API base URL, and never substitutes the system token. It returns
`undefined` for users not produced from a verified invocation, including the
SDK's unauthenticated user. A verified invocation without a user principal
can still provide tenant data, so check the callback inputs before acting on
behalf of a user.

This view is not a log projection: do not log it or its credential. Use
`userToken.token` only for outbound authentication.

The call-context builder accepts the bare UUID documented for Jira and Confluence in
[Forge Remote essentials](https://developer.atlassian.com/platform/forge/remote/essentials/),
as well as legacy Jira site ARIs. It does not interpret ARIs for other products
or use Bitbucket's `context.workspaceId` as a Cloud ID. A missing or malformed
Cloud ID leaves `tenant` undefined. Reject tenant-scoped requests before reading
or writing data if `tenant` is undefined; do not fall back to a shared tenant.

### Health probes

Import `createHealthRouter(monitor)` from `@forge-ahead/remote/express` and
mount it with `app.use(createHealthRouter(monitor))` to serve `GET /livez` and
`GET /readyz`. The router uses the monitor's readiness cache settings and
adds no authentication.

To expose FIT-protected diagnostics instead, mount the router behind the
existing middleware. This example protects both probes, including
`GET /diagnostics/readyz`:

```ts
import {
  createHealthRouter,
  forgeRemoteAuthMiddleware,
} from "@forge-ahead/remote/express";

// trustedAppId is the full app ARI from trusted deployment configuration.
app.use(
  "/diagnostics",
  forgeRemoteAuthMiddleware({ audience: trustedAppId }),
  createHealthRouter(monitor),
);
```

## Fastify Exports

| Export                          | Kind     | Description                                                                        |
| ------------------------------- | -------- | ---------------------------------------------------------------------------------- |
| `ForgeRemoteAuthHookOptions`    | type     | FIT validation, token headers, and optional outcome observer.                      |
| `forgeRemoteAuthHook(options?)` | function | Fastify `onRequest` hook that validates the FIT and attaches `forgeRemoteContext`. |

Fastify's `onAuthOutcome` uses the same [outcome contract as Express](#express-exports).
The hook notifies after attaching verified context and before the protected
handler runs, or before sending any failure response, including a `500`. The observer is not
awaited, and a throw or rejected promise does not change request handling.
For example, to send these events to Fastify's existing logger:

```ts
import { forgeRemoteAuthHook } from "@forge-ahead/remote/fastify";

app.addHook(
  "onRequest",
  forgeRemoteAuthHook({
    audience: trustedAppId,
    onAuthOutcome(outcome) {
      app.log.info(outcome);
    },
  }),
);
```

## Rovo Exports

**Jira/Rovo polling only.** `projectRovoTaskStatusUpdates` passes updates through
unless you opt in with `{ returnImmediately: true }`. It compacts only adjacent
`working` → `input-required` or `auth-required` pairs where both messages have
exactly one non-blank text part. The progress text is prepended to the pause
text, and the paired `working` update is omitted unless it is the initial update.
The initial update is never changed or removed. Repeated projection is safe, but
callers should project each sequence once.
This is not a general A2A lifecycle rule and does not apply to streaming.

| Export                                                  | Kind     | Description                                                                 |
| ------------------------------------------------------- | -------- | --------------------------------------------------------------------------- |
| `RovoPollingPresentationOptions`                        | type     | Options for opt-in Jira/Rovo polling projection.                            |
| `projectRovoTaskStatusUpdates(events, options?)`        | function | Projects SDK `TaskStatusUpdateEvent` values without mutating the input.     |
| `SendMessageParams`                                     | type     | Params for `message/send`.                                                  |
| `GetTaskParams`                                         | type     | Params for `tasks/get`; contains `id` and optional `historyLength`.         |
| `CancelTaskParams`                                      | type     | Params for `tasks/cancel`; contains `id`.                                   |
| `ResubscribeTaskParams`                                 | type     | Params for `tasks/resubscribe`; contains `id`.                              |
| `RovoAgentConnectorMethod`                              | type     | Supported SDK 1.x and slash-style JSON-RPC method names.                    |
| `RovoAgentConnectorRequest`                             | type     | JSON-RPC request shape for supported Rovo/Jira remote-agent methods.        |
| `RovoAgentConnectorResponse`                            | type     | A2A v1 `SendMessageResponse` JSON-RPC shape with the task at `result.task`. |
| `isRovoAgentConnectorRequest(request)`                  | function | Method and params shape predicate.                                          |
| `formatRovoAgentConnectorTaskResponse(task, contextId)` | function | Formats an A2A task for connector responses.                                |
| `formatRovoAgentConnectorResponse(id, task, contextId)` | function | Formats the task and returns it at `result.task`, retaining the request ID. |

For `SendMessage` and `SendStreamingMessage`, the guard expects the SDK 1.x
JSON-RPC wire shape: `params.message` has a nonempty `messageId`, an enum-name
`role` (`ROLE_USER` or `ROLE_AGENT`), and nonempty `parts`, each with one of
`text`, `raw`, `url`, or `data`. `params` may also carry `tenant`, `metadata`,
and `configuration` (including `returnImmediately`). The guard narrows the
original wire object; it does not decode it into an SDK `Message`, dispatch
requests, or handle streaming. The existing slash-style inputs and task
response formatter are unchanged.

## Non-Exported Surfaces

| Surface                      | Status                                                                                                                          |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `@forge-ahead/remote/verify` | Not exposed in `package.json` exports.                                                                                          |
| Framework adapters           | Forge FIT adapters are exposed through `@forge-ahead/remote/express` and `@forge-ahead/remote/fastify`.                         |
| Logging integration          | The pure record builders are available only through `@forge-ahead/remote/logging`; concrete logger integration is not included. |
| Storage integration          | Not included in this package.                                                                                                   |
| SSE transport writer         | Not included in this package.                                                                                                   |

<!-- markdownlint-enable MD013 -->
