# Derive Default Audience from FIT App ID

Superseded by [Bind FITs to a trusted app ID](0053-bind-fits-to-a-trusted-app-id.md).

Request-boundary validators will choose audience in this order: explicit
`audience`, caller-provided `deriveAudience(decodedPayload)`, then decoded FIT
`app.id`. If no audience can be derived, validation returns a 401 Problem
Details before attempting signature verification. This matches current reference
behavior while leaving deployment-specific app policy outside the core library.
