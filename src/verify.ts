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
  return jose.createRemoteJWKSet(parseJwksUrl(options));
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
    keyStore = jose.createRemoteJWKSet(jwksUrl);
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

export interface ValidateAuthHeaderOptions
  extends KeyStoreOptions,
    Pick<VerifyJwtOptions, "maxTokenAge"> {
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

  const expectedClaims = selectExpectedForgeInvocationClaims({
    audience: options.audience,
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
      jwks,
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
