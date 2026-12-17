# Debug Forge Invocation Token Validation

Use this guide
when a Forge Remote request is rejected
before application work starts.
It assumes the route already calls
`validateAuthHeader`,
`validateForgeRemoteRequest`,
or `forgeRemoteAuthMiddleware`.

## Return the library's Problem Details response

Use `toHttpAuthFailureResponse` at the HTTP boundary rather than sending
`result.error` directly. Clients always get `401 Unauthorized` with the
same detail, `Forge Remote authentication failed`. Pass the original problem
(not the mapped response body) to the rejected-authentication log builder so
operators can diagnose the failure.

```ts
import {
  toHttpAuthFailureResponse,
  validateForgeRemoteRequest,
} from "@forge-ahead/remote";

const result = await validateForgeRemoteRequest({
  audience: configuredForgeAppId, // from trusted server settings
  headers: {
    authorization: request.headers.authorization,
    appSystemToken: request.headers["x-forge-oauth-system"],
    appUserToken: request.headers["x-forge-oauth-user"],
  },
});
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
  emit(createRemoteAuthRejectedRecord({ ...correlation, problem: result.error }));
  const { status, body } = toHttpAuthFailureResponse(result.error);
  return sendResponse(status, body);
}

const context = result.value;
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

For a `401`, search for `remote.auth.rejected` using the request or trace ID.
Compare the record's `problem.detail` with the table below, not the client
response. For `500` and `502`, use the status to distinguish application and
JWKS retrieval failures.

| Status and logged detail                                               | Check                                                                                                                          | Likely owner                                |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------- |
| `401` — `Missing or malformed Authorization header`                    | Confirm the route is a Forge Remote invocation and receives `Authorization: Bearer <FIT>`.                                     | Route or Forge invocation configuration     |
| `401` — `Forge Invocation Token is not a well-formed JWT`              | Check header forwarding or request mutation. A FIT must have three compact-JWT segments.                                       | Proxy or caller                             |
| `401` — `Forge Invocation Token uses an unsupported signing algorithm` | Confirm the caller sends a Forge `RS256` FIT. Do not broaden the library allowlist.                                            | Caller or Forge integration                 |
| `401` — `Forge Invocation Token is missing a key ID`                   | Confirm the token is a Forge-issued FIT; key rotation requires a `kid`.                                                        | Caller or Forge integration                 |
| `401` — `Forge Invocation Token signing key is unknown`                | Check that the configured JWKS URL is Forge's JWKS and that the remote can refresh it. Retry only with a newly issued request. | Forge integration or JWKS configuration     |
| `401` — `Forge Invocation Token signature is invalid`                  | Check for token alteration, the wrong JWKS environment, or a non-Forge caller.                                                 | Proxy, environment configuration, or caller |
| `401` — `Forge Invocation Token has expired`                           | Check remote clock synchronization and request delay. Obtain a new Forge invocation rather than reusing the token.             | Remote runtime or caller                    |
| `401` — `Forge Invocation Token claims are not permitted`              | Check `audience` or `deriveAudience` against the Forge app ID and confirm the token issuer is `forge/invocation-token`.        | Remote configuration                        |
| `500` — `Forge Invocation Token verification failed unexpectedly`      | Check application-owned logs for verifier, custom resolver, or replay callback errors.                                         | Remote application                          |
| `502` — `Forge Invocation Token verification could not complete`       | Check DNS, TLS, egress, and reachability for the configured JWKS URL.                                                          | Remote infrastructure                       |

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
should return a `401` with a specific validator diagnostic for logging.
The mapped HTTP response is the same in all those cases.
The built-in JWKS resolver returns `502` through the validator when retrieval
fails. An unknown key is a `401`, and an unexpected error from a custom resolver
or the replay callback is a `500`. For a `500`, check application-owned logs
for those callbacks without logging FITs or forwarded tokens.

If that minimal reproduction does not follow the table,
retain only redacted configuration
and the safe Problem Details result
when reporting a library bug.
Do not attach production FITs or JWKS responses.

## Continue after authentication succeeds

A successful result means the FIT is verified;
it does not establish a route's forwarded-token requirements or application authorization.
Apply a [Remote Invocation Contract](apply-remote-invocation-contracts.md)
next when the route requires forwarded Forge tokens.
