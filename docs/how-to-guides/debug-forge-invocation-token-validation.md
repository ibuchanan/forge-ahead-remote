# Debug Forge Invocation Token Validation

Use this guide
when a Forge Remote request is rejected
before application work starts.
It assumes the route already calls
a validator from `createForgeRemoteRequestValidator`,
`validateAuthHeader`,
`validateForgeRemoteRequest`,
`forgeRemoteAuthMiddleware`,
or `forgeRemoteAuthHook`.

## Send only the failure's response

A failed validation returns a Remote Authentication Failure. Send only
`failure.response`: every `401` has the same body, `401 Unauthorized` with
detail `Forge Remote authentication failed`. Never send `failure.problem`;
it carries the specific diagnostic detail. Pass `failure.problem` (not the
response body) to the rejected-authentication log builder so operators can
diagnose the failure.

```ts
import { createForgeRemoteRequestValidator } from "@forge-ahead/remote";

// Created once; invalid trust configuration throws a TypeError here.
const validate = createForgeRemoteRequestValidator({
  audience: configuredForgeAppId, // from trusted server settings
});

const result = await validate(request.headers);
```

## Emit the safe request narrative

Use record builders from `@forge-ahead/remote/logging` and send their output to
your application-owned logger. Do not manually choose fields from a request or
`ForgeRemoteContext`.

```ts
import { log } from "@forge-ahead/logging";
import { validateRemoteInvocationContract } from "@forge-ahead/remote/invocation";
import {
  createRemoteAuthAcceptedRecord,
  createRemoteAuthRejectedRecord,
  createRemoteInvocationMatchedRecord,
  createRemoteInvocationMismatchedRecord,
  emitRemoteLogRecord,
  type RemoteLogRecord,
} from "@forge-ahead/remote/logging";

const emit = (record: RemoteLogRecord) => emitRemoteLogRecord(log, record);
const correlation = { requestId, traceId, spanId }; // supplied by the application

if (result.isErr()) {
  const failure = result.error;
  emit(createRemoteAuthRejectedRecord({ ...correlation, problem: failure.problem }));
  return sendResponse(failure.response.status, failure.response.body);
}

const { context } = result.value;
emit(createRemoteAuthAcceptedRecord({ ...correlation, context }));

// Use the contract declared for this route.
const match = validateRemoteInvocationContract(context, contract);
const invocation = { ...correlation, contract, forwardedTokens: context.forwardedTokens };
if (match.isErr()) {
  emit(createRemoteInvocationMismatchedRecord({ ...invocation, problem: match.error }));
  return sendResponse(match.error.status, match.error);
}
emit(createRemoteInvocationMatchedRecord(invocation));
```

For a matched A2A route, reuse `emit` and `correlation` at each lifecycle stage.
For example, one terminal status update produces:

```ts
import {
  createRemoteA2aCompletedRecord,
  createRemoteA2aSignalMappedRecord,
  createRemoteA2aStreamEncodedRecord,
} from "@forge-ahead/remote/logging";

const ids = { ...correlation, taskId, contextId };
// After mapping the provider-neutral signal:
emit(
  createRemoteA2aSignalMappedRecord({
    ...ids,
    signalCategory: "completed",
    mappedKind: "task-state-update",
    state: "completed",
    final: true,
  }),
);
// After encoding the stream envelope, if streaming:
emit(
  createRemoteA2aStreamEncodedRecord({
    ...ids,
    streamResponseKind: "task-status-update",
  }),
);
// When the task reaches its terminal outcome:
emit(createRemoteA2aCompletedRecord({ ...ids, state: "completed" }));
```

Search by `requestId` (or `traceId`) to follow `remote.auth.accepted` or
`remote.auth.rejected`, then `remote.invocation.matched` or
`remote.invocation.mismatched`, and finally `remote.a2a.signal.mapped`,
`remote.a2a.stream.encoded` if streaming, and `remote.a2a.completed`.
The adapter selects `debug`, `info`, or `warn` from the record level; enable
`debug` in your logger to see the mapping and encoding events. Logger selection,
sinks, retention, and sampling remain application-owned.

## Diagnose the reported failure

Diagnose with `failure.kind` and `failure.problem.detail`, never with the
client response. Search for `remote.auth.rejected` using the request or trace
ID and compare the record's `problem.detail` with the table below. If you
observe outcomes with `onAuthOutcome`, the outcome's `failure` field names the
same kind without any request data. For `500` and `502`, the status and kind
distinguish application and JWKS retrieval failures. The
[Public API Reference](../reference/public-api.md#authentication-failures)
lists every kind.

| `failure.kind`                                 | Status | Logged `problem.detail`                                        | Check                                                                                                                          | Likely owner                                |
| ---------------------------------------------- | ------ | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------- |
| `missing-or-malformed-authorization`           | `401`  | `Missing or malformed Authorization header`                    | Confirm the route is a Forge Remote invocation and receives `Authorization: Bearer <FIT>`.                                     | Route or Forge invocation configuration     |
| `malformed-forge-invocation-token`             | `401`  | `Forge Invocation Token is not a well-formed JWT`              | Check header forwarding or request mutation. A FIT must have three compact-JWT segments.                                       | Proxy or caller                             |
| `unsupported-forge-invocation-token-algorithm` | `401`  | `Forge Invocation Token uses an unsupported signing algorithm` | Confirm the caller sends a Forge `RS256` FIT. Do not broaden the library allowlist.                                            | Caller or Forge integration                 |
| `missing-forge-invocation-token-key-id`        | `401`  | `Forge Invocation Token is missing a key ID`                   | Confirm the token is a Forge-issued FIT; key rotation requires a `kid`.                                                        | Caller or Forge integration                 |
| `missing-expected-audience`                    | `401`  | `Unable to determine the expected audience`                    | Set `audience`, or make `deriveAudience` return a trusted app ID for this app.                                                 | Remote configuration                        |
| `isolated-cloud-label-not-allowed`             | `401`  | `Forge Invocation Token Isolated Cloud label is not allowed`   | Add the FIT's `icLabel` to `isolatedCloud.allowedLabels` only if the deployment trusts it.                                     | Remote configuration                        |
| `unknown-forge-invocation-token-key`           | `401`  | `Forge Invocation Token signing key is unknown`                | Check that the configured JWKS URL is Forge's JWKS and that the remote can refresh it. Retry only with a newly issued request. | Forge integration or JWKS configuration     |
| `invalid-forge-invocation-token-signature`     | `401`  | `Forge Invocation Token signature is invalid`                  | Check for token alteration, the wrong JWKS environment, or a non-Forge caller.                                                 | Proxy, environment configuration, or caller |
| `expired-forge-invocation-token`               | `401`  | `Forge Invocation Token has expired`                           | Check remote clock synchronization and request delay. Obtain a new Forge invocation rather than reusing the token.             | Remote runtime or caller                    |
| `forbidden-forge-invocation-token-claims`      | `401`  | `Forge Invocation Token claims are not permitted`              | Confirm the token issuer is `forge/invocation-token` and its `iat`, `nbf`, and age are within limits.                          | Caller or remote runtime                    |
| `untrusted-forge-app`                          | `401`  | `Forge Invocation Token was issued for a different Forge app`  | Check `audience` or `deriveAudience` against the Forge app ID; both `aud` and `app.id` must match.                             | Remote configuration                        |
| `forge-environment-not-allowed`                | `401`  | `Forge Invocation Token environment is not allowed`            | Compare `app.environment.type` with `allowedEnvironmentTypes`.                                                                 | Remote configuration or caller              |
| `forge-installation-not-allowed`               | `401`  | `Forge Invocation Token installation is not allowed`           | Compare `app.installationId` with `allowedInstallationIds`; reinstalls can change the ID.                                      | Remote configuration                        |
| `replayed-forge-invocation-token`              | `401`  | `Forge Invocation Token failed the replay check`               | The `checkReplay` store saw this `jti` before. Obtain a new Forge invocation rather than resending.                            | Caller or proxy retry                       |
| `forge-invocation-token-rejected`              | `401`  | `Forge Invocation Token verification failed`                   | Check the token and JWKS for other JOSE rejections, such as an invalid key or JWS.                                             | Caller or JWKS configuration                |
| `unexpected-verification-failure`              | `500`  | `Forge Invocation Token verification failed unexpectedly`      | Check application-owned logs for verifier, custom resolver, or replay callback errors.                                         | Remote application                          |
| `verification-infrastructure-failure`          | `502`  | `Forge Invocation Token verification could not complete`       | Check DNS, TLS, egress, and reachability for the configured JWKS URL.                                                          | Remote infrastructure                       |

## Isolate the verification boundary

To distinguish an application issue
from a library issue,
reproduce the request validation without your route's business logic.
Supply the same non-sensitive validation configuration
and a test JWKS resolver.

```ts
const result = await validateAuthHeader({
  authorization: `Bearer ${testFit}`,
  audience: configuredForgeAppId, // ari:cloud:ecosystem::app/<uuid>
  jwks: testJwks,
});
```

A valid `RS256` FIT
whose RSA public JWK has the matching `kid` should return an `ok` result.
A test token using `ES256`,
a missing `kid`,
a different RSA key,
an expired `exp`,
or a forbidden issuer/audience
should return a `401` failure with a specific `failure.kind` and
`failure.problem.detail` for logging.
`failure.response` is the same in all those cases.
The built-in JWKS resolver returns `502` through the validator when retrieval
fails. An unknown key is a `401`, and an unexpected error from a custom resolver
or the replay callback is a `500`. For a `500`, check application-owned logs
for those callbacks without logging FITs or forwarded tokens.

If that minimal reproduction does not follow the table,
retain only redacted configuration
and the failure's `kind` and `problem`
when reporting a library bug.
Do not attach production FITs or JWKS responses.

## Continue after authentication succeeds

A successful result means the FIT is verified;
it does not establish a route's forwarded-token requirements or application authorization.
Apply a [Remote Invocation Contract](apply-remote-invocation-contracts.md)
next when the route requires forwarded Forge tokens.
