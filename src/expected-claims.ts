import { ok, type Result } from "@forge-ahead/errors";
import {
  missingExpectedAudience,
  type RemoteAuthenticationFailure,
} from "./auth-failure";
import type { ForgeInvocationTokenPayload } from "./context";

export const FORGE_INVOCATION_TOKEN_ISSUER = "forge/invocation-token";

export interface ExpectedForgeInvocationClaims {
  audience: string;
  issuer: string;
}

export interface SelectExpectedForgeInvocationClaimsInput {
  audience?: string;
  deriveAudience?: (payload: ForgeInvocationTokenPayload) => string | undefined;
  unverifiedPayload: ForgeInvocationTokenPayload;
}

export function resolveAppId(
  payload: ForgeInvocationTokenPayload,
): string | undefined {
  const app = payload.app;
  if (typeof app !== "object" || app === null) {
    return undefined;
  }
  const id = (app as Record<string, unknown>).id;
  return typeof id === "string" ? id : undefined;
}

export function assertForgeAppId(
  audience: unknown,
): asserts audience is string {
  const appId =
    /^ari:cloud:ecosystem::app\/[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$/;
  if (
    typeof audience !== "string" ||
    audience !== audience.trim() ||
    !appId.test(audience)
  ) {
    throw new TypeError(
      "Expected a Forge app ID (ari:cloud:ecosystem::app/<uuid>)",
    );
  }
}

function selectAudience(
  input: SelectExpectedForgeInvocationClaimsInput,
): string | undefined {
  if (input.audience !== undefined) {
    return input.audience;
  }
  return input.deriveAudience?.(input.unverifiedPayload);
}

export function selectExpectedForgeInvocationClaims(
  input: SelectExpectedForgeInvocationClaimsInput,
): Result<ExpectedForgeInvocationClaims, RemoteAuthenticationFailure> {
  const audience = selectAudience(input);
  if (audience === undefined) {
    return missingExpectedAudience();
  }
  assertForgeAppId(audience);
  return ok({
    audience,
    issuer: FORGE_INVOCATION_TOKEN_ISSUER,
  });
}
