import type { JwtPayload } from "./jwt";

export interface ForgeInvocationTokenPayload extends JwtPayload {
  [claim: string]: unknown;
}

/** Read the product API base URL from the current invocation's verified FIT. */
export function getForgeApiBaseUrl(
  fit: ForgeInvocationTokenPayload,
): string | undefined {
  const { app } = fit;
  if (app === null || typeof app !== "object") {
    return undefined;
  }
  const { tenantApiBaseUrl, apiBaseUrl } = app as Record<string, unknown>;
  if (typeof tenantApiBaseUrl === "string" && tenantApiBaseUrl !== "") {
    return tenantApiBaseUrl;
  }
  return typeof apiBaseUrl === "string" && apiBaseUrl !== ""
    ? apiBaseUrl
    : undefined;
}

export interface ForgeRemoteContextVerification {
  audience: string;
  issuer?: string;
}

export type ForwardedForgeTokenKind = "system" | "user";

export interface ForwardedForgeToken {
  kind: ForwardedForgeTokenKind;
  /** Read directly for outbound authentication; never log this value. */
  readonly token: string;
}

export interface ForgeRemoteContextForwardedTokens {
  system?: ForwardedForgeToken;
  user?: ForwardedForgeToken;
}

export interface ForgeRemoteContext {
  fit: ForgeInvocationTokenPayload;
  verification: ForgeRemoteContextVerification;
  forwardedTokens?: ForgeRemoteContextForwardedTokens;
}

export interface BuildForgeRemoteContextInput {
  fit: ForgeInvocationTokenPayload;
  verification: ForgeRemoteContextVerification;
  forwardedSystemToken?: string;
  forwardedUserToken?: string;
}

function buildVerification(
  verification: ForgeRemoteContextVerification,
): ForgeRemoteContextVerification {
  return verification;
}

class RedactedForwardedToken implements ForwardedForgeToken {
  kind: ForwardedForgeTokenKind;
  readonly #token: string;

  constructor(kind: ForwardedForgeTokenKind, token: string) {
    this.kind = kind;
    this.#token = token;
  }

  get token(): string {
    return this.#token;
  }

  toJSON(): ForwardedForgeToken {
    return { kind: this.kind, token: "[REDACTED]" };
  }

  [Symbol.for("nodejs.util.inspect.custom")](): ForwardedForgeToken {
    return this.toJSON();
  }
}

function buildForwardedTokens(
  input: BuildForgeRemoteContextInput,
): ForgeRemoteContextForwardedTokens | undefined {
  if (
    input.forwardedSystemToken === undefined &&
    input.forwardedUserToken === undefined
  ) {
    return undefined;
  }
  const forwardedTokens: ForgeRemoteContextForwardedTokens = {};
  if (input.forwardedSystemToken !== undefined) {
    forwardedTokens.system = new RedactedForwardedToken(
      "system",
      input.forwardedSystemToken,
    );
  }
  if (input.forwardedUserToken !== undefined) {
    forwardedTokens.user = new RedactedForwardedToken(
      "user",
      input.forwardedUserToken,
    );
  }
  return forwardedTokens;
}

export function buildForgeRemoteContext(
  input: BuildForgeRemoteContextInput,
): ForgeRemoteContext {
  return {
    fit: input.fit,
    verification: buildVerification(input.verification),
    forwardedTokens: buildForwardedTokens(input),
  };
}
