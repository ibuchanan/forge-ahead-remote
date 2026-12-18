# Low-Level Verification Throws, Boundaries Return Result

Amended by [ADR 0055](0055-request-boundary-validators-return-remote-authentication-failures.md):
the boundaries now return `Result<..., RemoteAuthenticationFailure>`.

`verifyJwt()` and `verifyAndParseJwt()` will reject on verification failures like
normal async `jose` wrappers. `validateAuthHeader()` and
`validateForgeRemoteRequest()` are the request-boundary validators that convert
missing, malformed, invalid, and infrastructure failures into
`Result<..., ProblemDetails>` values with 401 or 502 status classification.
