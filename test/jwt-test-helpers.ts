import * as jose from "jose";

export const TEST_APP_ID =
  "ari:cloud:ecosystem::app/70e84df8-f694-4d54-9621-7862fe3af739";
export const OTHER_TEST_APP_ID =
  "ari:cloud:ecosystem::app/800e1694-28dc-4a05-90e5-d46e05a8fab1";

export interface TestKeyPair {
  kid: string;
  privateKey: jose.CryptoKey;
  jwks: jose.JWTVerifyGetKey;
  publicJwk: jose.JWK;
}

export async function generateTestKeyPair(kid: string): Promise<TestKeyPair> {
  const { publicKey, privateKey } = await jose.generateKeyPair("RS256");
  const jwk = await jose.exportJWK(publicKey);
  jwk.kid = kid;
  jwk.alg = "RS256";
  return {
    kid,
    privateKey,
    jwks: jose.createLocalJWKSet({ keys: [jwk] }),
    publicJwk: jwk,
  };
}

export interface SignTestJwtOptions {
  audience?: string;
  issuer?: string;
  expiresIn?: string;
}

export async function signTestJwt(
  keyPair: TestKeyPair,
  payload: jose.JWTPayload,
  options: SignTestJwtOptions = {},
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  let jwt = new jose.SignJWT({
    iat: now,
    nbf: now,
    jti: "test-jwt-id",
    ...payload,
  }).setProtectedHeader({ alg: "RS256", kid: keyPair.kid });
  if (!Object.hasOwn(payload, "exp")) {
    jwt = jwt.setExpirationTime(options.expiresIn ?? "25s");
  }
  if (options.audience !== undefined) {
    jwt = jwt.setAudience(options.audience);
  }
  if (options.issuer !== undefined) {
    jwt = jwt.setIssuer(options.issuer);
  } else if (!Object.hasOwn(options, "issuer")) {
    jwt = jwt.setIssuer("forge/invocation-token");
  }
  return jwt.sign(keyPair.privateKey);
}

/**
 * Flips the first character of the signature segment. The last base64url
 * character of a signature can encode padding bits that decoding ignores,
 * so tampering there sometimes leaves the decoded bytes unchanged; the
 * first character never has that ambiguity.
 */
export function tamperSignature(token: string): string {
  const [header, payload, signature] = token.split(".");
  const tamperedFirstChar = signature[0] === "A" ? "B" : "A";
  const tamperedSignature = `${tamperedFirstChar}${signature.slice(1)}`;
  return `${header}.${payload}.${tamperedSignature}`;
}

/**
 * Builds a classic "alg: none" unsigned JWT: a well-formed three-part
 * token with an empty signature segment, used to prove verification
 * rejects it rather than accepting or misclassifying it.
 */
export function createUnsignedJwt(payload: jose.JWTPayload): string {
  const header = Buffer.from(
    JSON.stringify({ alg: "none", typ: "JWT" }),
  ).toString("base64url");
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${header}.${body}.`;
}
