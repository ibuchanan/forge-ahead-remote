import { err, ok, type ProblemDetails, type Result } from "@forge-ahead/errors";
import * as jose from "jose";
import {
  forbiddenForgeInvocationTokenClaims,
  malformedForgeInvocationToken,
  missingForgeInvocationTokenKeyId,
  missingOrMalformedAuthorization,
  unsupportedForgeInvocationTokenAlgorithm,
  verificationFailureFromError,
} from "./auth-failure";
import {
  buildForgeRemoteContext,
  type ForgeInvocationTokenPayload,
  type ForgeRemoteContext,
} from "./context";
import {
  resolveAppId,
  selectExpectedForgeInvocationClaims,
} from "./expected-claims";
import { type JwtPayload, parseJwt } from "./jwt";

export const ATLASSIAN_FORGE_JWKS_URL =
  "https://forge.cdn.prod.atlassian-dev.net/.well-known/jwks.json";

const FORGE_INVOCATION_TOKEN_ALGORITHM = "RS256";

export interface CreateJwksKeyStoreOptions {
  jwksUrl?: string | URL;
}

export function createJwksKeyStore(
  options: CreateJwksKeyStoreOptions = {},
): jose.JWTVerifyGetKey {
  return jose.createRemoteJWKSet(
    new URL(options.jwksUrl ?? ATLASSIAN_FORGE_JWKS_URL),
  );
}

export interface VerifyJwtOptions {
  token: string;
  audience: string;
  jwks?: jose.JWTVerifyGetKey;
  jwksUrl?: string | URL;
  issuer?: string;
  /** Maximum age in seconds from FIT issuance. Defaults to 25 seconds. */
  maxTokenAge?: number;
}

const keyStoresByUrl = new Map<string, jose.JWTVerifyGetKey>();

function resolveKeyStore(options: VerifyJwtOptions): jose.JWTVerifyGetKey {
  if (options.jwks !== undefined) {
    return options.jwks;
  }

  const jwksUrl = new URL(options.jwksUrl ?? ATLASSIAN_FORGE_JWKS_URL).href;
  let keyStore = keyStoresByUrl.get(jwksUrl);
  if (keyStore === undefined) {
    keyStore = createJwksKeyStore({ jwksUrl });
    keyStoresByUrl.set(jwksUrl, keyStore);
  }
  return keyStore;
}

export async function verifyJwt(
  options: VerifyJwtOptions,
): Promise<jose.JWTVerifyResult> {
  const keyStore = resolveKeyStore(options);
  return jose.jwtVerify(options.token, keyStore, {
    algorithms: [FORGE_INVOCATION_TOKEN_ALGORITHM],
    requiredClaims: ["exp", "iat", "nbf", "jti"],
    maxTokenAge: options.maxTokenAge ?? 25,
    clockTolerance: 0,
    audience: options.audience,
    issuer: options.issuer,
  });
}

export async function verifyAndParseJwt(
  options: VerifyJwtOptions,
): Promise<JwtPayload> {
  const { payload } = await verifyJwt(options);
  return payload;
}

export interface ValidateAuthHeaderOptions
  extends Pick<VerifyJwtOptions, "maxTokenAge"> {
  jwks?: jose.JWTVerifyGetKey;
  jwksUrl?: string | URL;
  /** Trusted app ID from remote configuration. */
  audience?: string;
  issuer?: string;
  /**
   * Looks up a trusted app ID in remote configuration. The decoded payload
   * is unverified and may only be used as a lookup key, never as the source
   * of the expected app ID. Return undefined when there is no trusted match.
   */
  deriveAudience?: (payload: ForgeInvocationTokenPayload) => string | undefined;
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

  const expectedClaims = selectExpectedForgeInvocationClaims({
    audience: options.audience,
    issuer: options.issuer,
    deriveAudience: options.deriveAudience,
    unverifiedPayload,
  });
  if (expectedClaims.isErr()) {
    return err(expectedClaims.error);
  }
  const { audience, issuer } = expectedClaims.value;

  try {
    const payload = await verifyAndParseJwt({
      token,
      audience,
      issuer,
      jwks: options.jwks,
      jwksUrl: options.jwksUrl,
      maxTokenAge: options.maxTokenAge,
    });
    if (resolveAppId(payload) !== audience) {
      return forbiddenForgeInvocationTokenClaims();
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
  return { status: problem.status ?? 500, body: problem };
}
