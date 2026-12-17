/** Allowlisted result of an observed Forge Invocation Token verification. */
export type ForgeRemoteAuthOutcome =
  | { event: "remote.auth.accepted" }
  | {
      event: "remote.auth.rejected";
      reason: "authentication-rejected";
      status: 401;
    }
  | {
      event: "remote.auth.rejected";
      reason: "verification-unavailable";
      status: 502;
    };

export type OnAuthOutcome = (
  outcome: ForgeRemoteAuthOutcome,
) => void | Promise<void>;

export function notifyAuthOutcome(
  observer: OnAuthOutcome | undefined,
  outcome: ForgeRemoteAuthOutcome,
): void {
  if (observer === undefined) {
    return;
  }
  try {
    void Promise.resolve(observer(outcome)).catch(() => undefined);
  } catch {
    // Observers must not change request handling.
  }
}
