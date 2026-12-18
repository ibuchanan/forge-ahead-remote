# Forge Invocation Token JWT Verification

A Forge Invocation Token (FIT) is the Bearer token
that Forge sends to a remote backend.
It is a JSON Web Token (JWT):
three dot-separated parts containing a header, a payload, and a signature.
The payload holds named values called claims,
such as the token's issuer, audience, and expiry.
The header and payload can be decoded by anyone who has the token.
Decoding them does **not** prove
that Forge created the token
or that its contents are safe to use.

A remote may use FIT data for
identity,
tenant context,
and application context
only after it has verified the token's signature and required claims.

## What `RS256` means for a FIT

The FIT header contains `alg`,
the algorithm the token says was used to sign it.
This package accepts only `RS256` for Forge FITs.
`RS256` means an RSA public-key signature checked with SHA-256.

This is an explicit policy,
not just a compatibility setting.
The header is untrusted until the signature succeeds,
so it must not choose which kinds of signatures the remote is willing to accept.
The package first rejects every algorithm other than `RS256`,
then resolves a key for `RS256`.
That prevents a token signed with another scheme
from being treated as a Forge FIT.

Forge documents the broader contract:
it sends the FIT in the Bearer Authorization header,
and remote backends must validate it
against Forge's JWKS for their application audience.
See [Forge Remote essentials: verifying remote requests](https://developer.atlassian.com/platform/forge/remote/essentials/)
and the [Forge Remote invocation contract](https://developer.atlassian.com/platform/forge/forge-remote-invocation-contract/).
Those documents establish the Forge-specific transport and verification responsibility.
The exact meaning of `RS256`
and the reason to pin accepted algorithms
come from the JSON Web Signature (JWS) and JSON Web Algorithms (JWA) standards
cited in the [Public API Reference](../reference/public-api.md).

## App binding required by Forge

[Forge Remote essentials](https://developer.atlassian.com/platform/forge/remote/essentials/#verifying-remote-requests)
requires two separate checks in addition to signature verification:

1. Verify the JWT audience (`aud`) against the app ID configured by the remote
   operator from a trusted source, such as the Forge developer console.
2. Verify that `app.id` in the signature-verified payload matches that same
   configured app ID. A missing or mismatched `app.id` must not authenticate.

The request validators and framework adapters should reject a request when no
trusted app ID is configured. Neither `aud` nor `app.id` from the incoming FIT
can supply that trust. If decoded claims are used to select among trusted app
configurations, a lookup miss must reject the request, not fall back to a claim.

Set `audience` to the app ID from trusted server settings. For multiple apps,
`deriveAudience` may instead look up an app ID in trusted configuration. The
validators return 401 when neither supplies a usable ID, and only return a
verified payload or context after both app-binding checks pass. Existing callers
that relied on the token-derived default must now configure a trusted app ID.

## How Forge's public key is selected

Forge publishes public signing keys as a JSON Web Key Set (JWKS).
A key set can contain several keys during normal key rotation.
The FIT header's `kid` value is the key identifier:
it tells the resolver which published public key to try.
The request validators require a non-empty `kid`.

The request validators and the Express and Fastify adapters share a remote
key store per resolved JWKS URL (including the default) within the loaded
package instance. A caller-supplied `jwks` resolver takes precedence and controls
its own caching. Calling `createJwksKeyStore()` directly still creates a fresh
resolver. Use trusted configuration for `jwksUrl`, not request input. Remote
JWKS URLs must use HTTPS. For local tests that serve keys over plain HTTP, set
`allowInsecureJwksUrl: true`; leave it off in production.

The shared resolver uses `jose` defaults: a fetched key set stays fresh for
10 minutes. A verification after that window refreshes it. During rotation,
a `kid` missing from the cached set triggers a refresh only after the
30-second cooldown since the last successful fetch. A token signed with a new
key can therefore be rejected during cooldown; publishing the new public key
before using it to sign tokens gives resolvers time to pick it up.

Selecting a key is not the same as trusting the token.
After selecting the matching RSA public key,
the package verifies the FIT signature with RSA-SHA256.
Only a successful signature check
proves that Forge signed the header and payload together.

The library must read some unverified information before that point.
It reads the header to enforce `RS256` and find `kid`;
it may also decode the payload to look up an expected audience in trusted configuration. The issuer is always `forge/invocation-token`.
This data is only an input to verification.
It is never
authorization,
tenant identity,
user identity,
or trusted application context
on its own.

## What is verified, and in what sense

After signature verification,
the package checks the claims that constrain
how the FIT may be used:

- **Issuer** identifies the expected token issuer.
  Request validators default it to `forge/invocation-token`.
- **Audience** identifies the Forge application that may accept the token.
- **Expiry (`exp`)** is the instant at which the token stops being valid.
- **Issued at (`iat`)** must not be in the future and limits how old the token can be.
- **Not before (`nbf`)** prevents the token from being used before it becomes valid.
- **Token ID (`jti`)** must be present. The library does not track previously seen IDs by default; request validators can use a [caller-supplied replay check](../reference/public-api.md#replay-detection).

All four claims are required. The default maximum age is 25 seconds from `iat`,
matching the interval shown in the
[documented FIT example](https://developer.atlassian.com/platform/forge/remote/essentials/#the-forge-invocation-token-fit).
Set `maxTokenAge` (in seconds) in the verifier, request validator, or framework
adapter to override that limit. The override never bypasses `exp` or `nbf`.
Clock tolerance is zero: expiry is enforced at `exp`, future `iat` or `nbf`
values are rejected, and an age greater than the configured maximum is rejected.
Keep the remote's clock synchronized.

A token is acceptable only when its signature and these checks all succeed.
A valid signature alone is not enough:
a correctly signed token for another app,
or one that has expired,
must still be rejected.

## Why the failures are different

Every failed verification at the request boundary produces one
Remote Authentication Failure with a stable, named `kind`.
That one value carries
the diagnostic Problem Details (`problem`),
the HTTP Auth Failure Mapping (`response`),
and the Remote Authentication Outcome (`outcome`),
so the log record, the client response, and observers cannot disagree.

A `401` means the request could not be authenticated. The HTTP response is
intentionally generic: every `401` shares one body. The kind and
`problem.detail`, which belong in logs only, preserve safe distinctions
between a malformed token,
an unsupported algorithm,
a missing key ID,
an unknown key,
an invalid signature,
an expired token,
a token for another app,
a disallowed environment, installation, or Isolated Cloud label,
a replayed token,
and other forbidden claims.
Neither the response nor the outcome includes
the FIT,
its claims,
or key material.

A `502` means JWKS retrieval failed, for example because the remote could not
reach the configured URL or received an invalid key set. A `500` instead means
verification failed unexpectedly, for example because the replay callback
threw. Both fail closed without exposing the underlying error to clients, and
both still produce an outcome, so observers see exactly one outcome for every
request. See
[ADR 0055](../adr/0055-request-boundary-validators-return-remote-authentication-failures.md)
and [ADR 0056](../adr/0056-every-forge-remote-request-has-one-authentication-outcome.md).

For operational diagnosis,
see [Debug Forge Invocation Token validation](../how-to-guides/debug-forge-invocation-token-validation.md).
For the API contract, standards, and isolated-cloud JWKS routing,
see the [Public API Reference](../reference/public-api.md).
