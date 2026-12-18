# Every Forge Remote Request Has One Authentication Outcome

Every authenticated or failed Forge Remote request produces exactly one Remote
Authentication Outcome. Acceptance is `remote.auth.accepted`. A failure is
`remote.auth.rejected` with a coarse reason and its status:
`authentication-rejected` (401), `verification-unavailable` (502), or
`verification-failed` (500). A failure outcome also names the Remote
Authentication Failure kind. Outcomes never carry request data, claims, tokens,
credentials, or exception messages.

This reverses the earlier choice to leave unexpected verification failures
unobserved. Without an outcome, an observer can't tell "the verifier crashed"
apart from "nothing happened". An unexpected failure (a throwing replay check,
an untyped error from an injected key resolver, or a bug) stays a 500 rather
than a 401. No verdict on the token was reached; the cause is the service's own
code or callback; and a 5xx is retryable. Both statuses fail closed.

Kinds are fixed names, not request data, so naming them in outcomes doesn't
change what an observer can learn about a request. Without them, operators
using the framework adapters had no way to find out why a FIT was rejected.
Clients still receive the same generic 401 body.

The kind that previously covered every rejected claim is split, so the common
trust misconfigurations can be told apart: `untrusted-forge-app` (the FIT's
`aud` or `app.id` names another app), `forge-environment-not-allowed`,
`forge-installation-not-allowed`, `isolated-cloud-label-not-allowed`, and
`replayed-forge-invocation-token`. Other jose claim validation failures remain
`forbidden-forge-invocation-token-claims`.

The package has a single downstream consumer, so changes to the set of kinds are
ordinary breaking changes. We don't promise that the union only grows.
