import type { RemoteAuthenticationOutcome } from "./auth-failure";

export type OnAuthOutcome = (
  outcome: RemoteAuthenticationOutcome,
) => void | Promise<void>;

export function notifyAuthOutcome(
  observer: OnAuthOutcome | undefined,
  outcome: RemoteAuthenticationOutcome,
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
