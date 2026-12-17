# Bind FITs to a trusted app ID

Supersedes [ADR 0025](0025-derive-default-audience-from-fit-app-id.md).

The request validators require a trusted app ID from explicit `audience` or, if
omitted, a `deriveAudience` lookup into trusted configuration. They reject missing
or blank IDs before JWT verification and never use a FIT claim as the fallback.
After verifying the JWT audience against that ID, the validators also require the
verified `app.id` to match it, as specified by
[Forge Remote essentials](https://developer.atlassian.com/platform/forge/remote/essentials/#verifying-remote-requests).

This breaks callers that relied on implicit audience selection. The lookup hook
is retained for remotes serving multiple apps, but its result must come from
trusted configuration; a lookup miss rejects the request.
