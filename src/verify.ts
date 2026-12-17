import { err, ok, type ProblemDetails, type Result } from "@forge-ahead/errors";
import * as jose from "jose";
import {
  forbiddenForgeInvocationTokenClaims,
  malformedForgeInvocationToken,
  missingForgeInvocationTokenKeyId,
  missingOrMalformedAuthorization,
  unsupportedForgeInvocationTokenAlgorithm,
  verificationFailureFromError,
  JwksRetrievalError,
  unexpectedVerificationFailure,
} from "./auth-failure";
import {
  buildForgeRemoteContext,
  type ForgeInvocationTokenPayload,
  type ForgeRemoteContext,
} from "./context";
import {
  assertForgeAppId,
  FORGE_INVOCATION_TOKEN_ISSUER,
  resolveAppId,
  selectExpectedForgeInvocationClaims,
} from "./expected-claims";
import { type JwtPayload, parseJwt } from "./jwt";

export const ATLASSIAN_FORGE_JWKS_URL =
  "https://forge.cdn.prod.atlassian-dev.net/.well-known/jwks.json";

const FORGE_INVOCATION_TOKEN_ALGORITHM = "RS256";

export interface CreateJwksKeyStoreOptions {
  jwksUrl?: string | URL;
  /** Allow plain HTTP in non-production environments only. */
  allowInsecureJwksUrl?: boolean;
}

function parseJwksUrl(options: CreateJwksKeyStoreOptions): URL {
  const url = new URL(options.jwksUrl ?? ATLASSIAN_FORGE_JWKS_URL);
  if (
    url.protocol !== "https:" &&
    !(url.protocol === "http:" && options.allowInsecureJwksUrl === true)
  ) {
    throw new TypeError("JWKS URL must use HTTPS");
  }
  return url;
}

export function createJwksKeyStore(
  options: CreateJwksKeyStoreOptions = {},
): jose.JWTVerifyGetKey {
  const resolveKey = jose.createRemoteJWKSet(parseJwksUrl(options), {
    [jose.customFetch]: async (...args) => {
      try {
        return await fetch(...args);
      } catch (cause) {
        throw new JwksRetrievalError("JWKS fetch failed", { cause });
      }
    },
  });
  return async (...args) => {
    try {
      return await resolveKey(...args);
    } catch (cause) {
      // The remote JOSE resolver uses the base class for non-200 or non-JSON responses.
      if (
        cause instanceof jose.errors.JOSEError &&
        cause.constructor === jose.errors.JOSEError
      ) {
        throw new JwksRetrievalError("JWKS response could not be read", {
          cause,
        });
      }
      throw cause;
    }
  };
}

export interface VerifyJwtOptions extends CreateJwksKeyStoreOptions {
  token: string;
  audience: string;
  jwks?: jose.JWTVerifyGetKey;
  /** Maximum age in seconds from FIT issuance. Defaults to 25 seconds. */
  maxTokenAge?: number;
}

const keyStoresByUrl = new Map<string, jose.JWTVerifyGetKey>();

type KeyStoreOptions = CreateJwksKeyStoreOptions &
  Pick<VerifyJwtOptions, "jwks">;

function resolveKeyStore(options: KeyStoreOptions): jose.JWTVerifyGetKey {
  if (options.jwks !== undefined) {
    return options.jwks;
  }

  const jwksUrl = parseJwksUrl(options);
  let keyStore = keyStoresByUrl.get(jwksUrl.href);
  if (keyStore === undefined) {
    keyStore = createJwksKeyStore({ ...options, jwksUrl });
    keyStoresByUrl.set(jwksUrl.href, keyStore);
  }
  return keyStore;
}

export async function verifyJwt(
  options: VerifyJwtOptions,
): Promise<jose.JWTVerifyResult> {
  assertForgeAppId(options.audience);
  const keyStore = resolveKeyStore(options);
  return jose.jwtVerify(options.token, keyStore, {
    algorithms: [FORGE_INVOCATION_TOKEN_ALGORITHM],
    requiredClaims: ["exp", "iat", "nbf", "jti"],
    maxTokenAge: options.maxTokenAge ?? 25,
    clockTolerance: 0,
    audience: options.audience,
    issuer: FORGE_INVOCATION_TOKEN_ISSUER,
  });
}

export async function verifyAndParseJwt(
  options: VerifyJwtOptions,
): Promise<JwtPayload> {
  const { payload } = await verifyJwt(options);
  return payload;
}

const IC_LABEL_PATTERN = /^[a-z0-9_-]{1,50}$/;
const IC_LABEL_PLACEHOLDER = "{IC_LABEL}";

export interface ValidateAuthHeaderOptions
  extends KeyStoreOptions,
    Pick<VerifyJwtOptions, "maxTokenAge"> {
  /** Trusted deployment configuration for Isolated Cloud FITs. */
  isolatedCloud?: {
    jwksUrlTemplate: string;
    allowedLabels: readonly string[];
  };
  /** Allowed FIT app.environment.type values. Omit for no restriction. */
  allowedEnvironmentTypes?: readonly string[];
  /** Allowed FIT app.installationId values. Omit for no restriction. */
  allowedInstallationIds?: readonly string[];
  /** Atomically record first use of a verified FIT. Return true to accept. */
  checkReplay?: (jti: string, expiresAt: number) => boolean | Promise<boolean>;
  /** Trusted app ID (ari:cloud:ecosystem::app/<uuid>) from remote configuration. */
  audience?: string;
  /**
   * Looks up a trusted app ID in remote configuration. The decoded payload
   * is unverified and may only be used as a lookup key, never as the source
   * of the expected app ID. Return undefined when there is no trusted match.
   */
  deriveAudience?: (payload: ForgeInvocationTokenPayload) => string | undefined;
}

export function validateAuthConfiguration(
  options: ValidateAuthHeaderOptions,
): jose.JWTVerifyGetKey {
  if (options.audience !== undefined) {
    assertForgeAppId(options.audience);
  }
  const { isolatedCloud } = options;
  if (isolatedCloud !== undefined) {
    const { jwksUrlTemplate, allowedLabels } = isolatedCloud;
    if (!jwksUrlTemplate.includes(IC_LABEL_PLACEHOLDER)) {
      throw new TypeError(
        "Isolated Cloud JWKS template must include {IC_LABEL}",
      );
    }
    for (const label of allowedLabels.length > 0
      ? allowedLabels
      : ["example"]) {
      if (typeof label !== "string" || !IC_LABEL_PATTERN.test(label)) {
        throw new TypeError("Invalid configured Isolated Cloud label");
      }
      parseJwksUrl({
        jwksUrl: jwksUrlTemplate.replaceAll(IC_LABEL_PLACEHOLDER, label),
        allowInsecureJwksUrl: options.allowInsecureJwksUrl,
      });
    }
  }
  return resolveKeyStore(options);
}

export interface ValidateAuthHeaderInput extends ValidateAuthHeaderOptions {
  authorization?: string;
}

function extractBearerToken(
  authorization: string | undefined,
): string | undefined {
  if (authorization === undefined) {
    return undefined;
  }
  const match = /^Bearer (.+)$/.exec(authorization);
  return match?.[1];
}

interface VerifiedForgeInvocationToken {
  payload: ForgeInvocationTokenPayload;
  audience: string;
  issuer: string;
}

async function verifyForgeInvocationTokenFromAuthorization(
  authorization: string | undefined,
  options: ValidateAuthHeaderOptions,
): Promise<Result<VerifiedForgeInvocationToken, ProblemDetails>> {
  const jwks = validateAuthConfiguration(options);
  const token = extractBearerToken(authorization);
  if (token === undefined) {
    return missingOrMalformedAuthorization();
  }

  let unverifiedPayload: ForgeInvocationTokenPayload;
  try {
    const { header, payload } = parseJwt(token);
    if (header.alg !== FORGE_INVOCATION_TOKEN_ALGORITHM) {
      return unsupportedForgeInvocationTokenAlgorithm();
    }
    if (typeof header.kid !== "string" || header.kid.length === 0) {
      return missingForgeInvocationTokenKeyId();
    }
    unverifiedPayload = payload as ForgeInvocationTokenPayload;
  } catch {
    return malformedForgeInvocationToken();
  }

  // Capture the routing hint before handing the decoded payload to caller code.
  const { icLabel } = unverifiedPayload;
  const expectedClaims = selectExpectedForgeInvocationClaims({
    audience: options.audience,
    deriveAudience: options.deriveAudience,
    unverifiedPayload,
  });
  if (expectedClaims.isErr()) {
    return err(expectedClaims.error);
  }
  const { audience, issuer } = expectedClaims.value;

  let selectedJwks = jwks;
  if (icLabel !== undefined) {
    const { isolatedCloud } = options;
    if (
      typeof icLabel !== "string" ||
      !IC_LABEL_PATTERN.test(icLabel) ||
      !isolatedCloud?.allowedLabels.includes(icLabel)
    ) {
      return forbiddenForgeInvocationTokenClaims();
    }
    selectedJwks = resolveKeyStore({
      jwksUrl: isolatedCloud.jwksUrlTemplate.replaceAll(
        IC_LABEL_PLACEHOLDER,
        icLabel,
      ),
      allowInsecureJwksUrl: options.allowInsecureJwksUrl,
    });
  }

  try {
    const payload = await verifyAndParseJwt({
      token,
      audience,
      jwks: selectedJwks,
      maxTokenAge: options.maxTokenAge,
    });
    if (resolveAppId(payload) !== audience) {
      return forbiddenForgeInvocationTokenClaims();
    }
    const app = payload.app as Record<string, unknown>;
    const environment = app.environment;
    const environmentType =
      typeof environment === "object" &&
      environment !== null &&
      "type" in environment
        ? environment.type
        : undefined;
    if (
      options.allowedEnvironmentTypes !== undefined &&
      (typeof environmentType !== "string" ||
        !options.allowedEnvironmentTypes.includes(environmentType))
    ) {
      return forbiddenForgeInvocationTokenClaims();
    }
    if (
      options.allowedInstallationIds !== undefined &&
      (typeof app.installationId !== "string" ||
        !options.allowedInstallationIds.includes(app.installationId))
    ) {
      return forbiddenForgeInvocationTokenClaims();
    }
    if (options.checkReplay !== undefined) {
      const { jti, exp } = payload;
      if (
        typeof jti !== "string" ||
        jti.length === 0 ||
        typeof exp !== "number" ||
        !Number.isFinite(exp)
      ) {
        return forbiddenForgeInvocationTokenClaims();
      }
      try {
        if ((await options.checkReplay(jti, exp)) !== true) {
          return forbiddenForgeInvocationTokenClaims();
        }
      } catch {
        return unexpectedVerificationFailure();
      }
    }
    return ok({
      payload,
      audience,
      issuer,
    });
  } catch (error) {
    return verificationFailureFromError(error);
  }
}

export async function validateAuthHeader(
  input: ValidateAuthHeaderInput,
): Promise<Result<ForgeInvocationTokenPayload, ProblemDetails>> {
  const result = await verifyForgeInvocationTokenFromAuthorization(
    input.authorization,
    input,
  );
  return result.map((verified) => verified.payload);
}

export interface ForgeRemoteRequestHeaders {
  authorization?: string;
  appSystemToken?: string;
  appUserToken?: string;
}

export interface ValidateForgeRemoteRequestInput
  extends ValidateAuthHeaderOptions {
  headers: ForgeRemoteRequestHeaders;
}

export async function validateForgeRemoteRequest(
  input: ValidateForgeRemoteRequestInput,
): Promise<Result<ForgeRemoteContext, ProblemDetails>> {
  const result = await verifyForgeInvocationTokenFromAuthorization(
    input.headers.authorization,
    input,
  );
  return result.map((verified) =>
    buildForgeRemoteContext({
      fit: verified.payload,
      verification: { audience: verified.audience, issuer: verified.issuer },
      forwardedSystemToken: input.headers.appSystemToken,
      forwardedUserToken: input.headers.appUserToken,
    }),
  );
}

export interface HttpAuthFailureResponse {
  status: number;
  body: ProblemDetails;
}

export function toHttpAuthFailureResponse(
  problem: ProblemDetails,
): HttpAuthFailureResponse {
  if (problem.status === 401) {
    return {
      status: 401,
      body: {
        type: "https://httpstatuses.io/401",
        title: "Unauthorized",
        status: 401,
        detail: "Forge Remote authentication failed",
      },
    };
  }
  return { status: problem.status ?? 500, body: problem };
}
