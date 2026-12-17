# Validate Forge Remote trust configuration

Supersedes [ADR 0024](0024-default-issuer-only-at-request-boundary.md) and
extends [ADR 0053](0053-bind-fits-to-a-trusted-app-id.md).

FIT verification always enforces the Forge issuer, including in the low-level
verifier. Expected audiences must be full Forge app IDs, not bare UUIDs or
arbitrary JWT audience strings. Remote key sets use HTTPS by default; plain
HTTP requires explicit opt-in for non-production use.

The framework adapters reject invalid explicit configuration at setup. The
standalone validators reject it when called, before reading the token. A
trusted audience lookup can only be evaluated once the token has been decoded;
a missing match still returns an authentication rejection.
