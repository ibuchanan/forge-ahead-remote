# Request-Boundary Validators Return Remote Authentication Failures

Supersedes [ADR 0008](0008-provide-data-only-http-auth-failure-mapping.md) and
amends [ADR 0021](0021-low-level-verification-throws-boundaries-return-result.md).

Every request-boundary validator (`validateAuthHeader()`,
`validateForgeRemoteRequest()`, and the validator returned by
`createForgeRemoteRequestValidator()`) returns the same Remote Authentication
Failure on its error side, not bare Problem Details. The failure carries its
named kind, the diagnostic Problem Details (specific detail, for logs), the
caller-safe HTTP response (a generic body for every 401), and its Remote
Authentication Outcome. There is no separate HTTP Auth Failure Mapping helper:
the mapping is part of the failure.

Previously the kind existed only as English text inside `detail`. Each
framework adapter and every direct caller had to map Problem Details to a
response and work out the outcome from the HTTP status. That logic was
duplicated, the specific detail was easy to send by mistake, and tests had to
pin message strings. Carrying everything on one value makes the safe path the
only path, and tests can match on kinds.

The preferred entry point is prepared once: `createForgeRemoteRequestValidator()`
validates trust configuration at creation (throwing, per
[ADR 0054](0054-validate-forge-remote-trust-configuration.md)) and is then called
per request with a framework-neutral header record. It owns the Forge header
names, case-insensitive lookup, and multi-value handling, so adapters and
callers don't repeat that knowledge. Raw headers are still not kept in the
Forge Remote Context ([ADR 0030](0030-context-excludes-raw-request-headers.md)).
`validateForgeRemoteRequest()` remains as a one-shot wrapper with the same
input, for scripts and serverless handlers.

We rejected keeping Problem Details as the error type with the kind added as an
RFC 9457 extension member. It would still need separate helpers for the
response and the outcome, which leaves the interface shallow. We also rejected
giving only the prepared validator the richer value, which would have left two
failure shapes in the public interface.
