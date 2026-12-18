import {
  err,
  type ProblemDetails,
  type Result,
  StandardError,
} from "@forge-ahead/errors";
import * as jose from "jose";
import { JwtParseError } from "./jwt";

/** The named kind of a Remote Authentication Failure. */
export type RemoteAuthenticationFailureKind =
  | "unsupported-forge-invocation-token-algorithm"
  | "missing-forge-invocation-token-key-id"
  | "unknown-forge-invocation-token-key"
  | "expired-forge-invocation-token"
  | "forbidden-forge-invocation-token-claims"
  | "untrusted-forge-app"
  | "forge-environment-not-allowed"
  | "forge-installation-not-allowed"
  | "isolated-cloud-label-not-allowed"
  | "replayed-forge-invocation-token"
  | "invalid-forge-invocation-token-signature"
  | "missing-or-malformed-authorization"
  | "malformed-forge-invocation-token"
  | "missing-expected-audience"
  | "forge-invocation-token-rejected"
  | "verification-infrastructure-failure"
  | "unexpected-verification-failure";

/** The observer-safe outcome of a failed Forge Remote request authentication. */
export interface RemoteAuthenticationFailureOutcome {
  event: "remote.auth.rejected";
  reason:
    | "authentication-rejected"
    | "verification-unavailable"
    | "verification-failed";
  status: 401 | 500 | 502;
  failure: RemoteAuthenticationFailureKind;
}

/** Every authenticated or failed Forge Remote request has exactly one. */
export type RemoteAuthenticationOutcome =
  { event: "remote.auth.accepted" } | RemoteAuthenticationFailureOutcome;

/**
 * The single description of why authenticating a Forge Remote request did not
 * succeed, carrying its diagnostic Problem Details, the caller-facing HTTP
 * response, and the Remote Authentication Outcome.
 */
export interface RemoteAuthenticationFailure {
  kind: RemoteAuthenticationFailureKind;
  /** Diagnostic Problem Details with the specific detail. Log; don't send. */
  problem: ProblemDetails;
  /** Safe to send: rejections share one generic 401 body. */
  response: { status: 401 | 500 | 502; body: ProblemDetails };
  outcome: RemoteAuthenticationFailureOutcome;
}

export class JwksRetrievalError extends Error {}

const AUTH_REJECTION_ERROR_TYPES: readonly (new (...args: never[]) => Error)[] =
  [
    jose.errors.JWTClaimValidationFailed,
    jose.errors.JWSSignatureVerificationFailed,
    jose.errors.JWTInvalid,
    jose.errors.JWSInvalid,
    jose.errors.JWKInvalid,
    jose.errors.JWKSNoMatchingKey,
    // An attacker-controlled token can present an unsupported or
    // disallowed "alg" (e.g. the classic unsigned "alg: none" token);
    // that is a property of the token, not an infrastructure failure.
    jose.errors.JOSENotSupported,
    jose.errors.JOSEAlgNotAllowed,
    JwtParseError,
  ];

function isAuthRejection(error: unknown): boolean {
  return AUTH_REJECTION_ERROR_TYPES.some(
    (ErrorType) => error instanceof ErrorType,
  );
}

function toProblemStatus(
  reason: RemoteAuthenticationFailureKind,
): 401 | 500 | 502 {
  switch (reason) {
    case "verification-infrastructure-failure":
      return 502;
    case "unexpected-verification-failure":
      return 500;
    default:
      return 401;
  }
}

function toProblemMessage(reason: RemoteAuthenticationFailureKind): string {
  switch (reason) {
    case "unsupported-forge-invocation-token-algorithm":
      return "Forge Invocation Token uses an unsupported signing algorithm";
    case "missing-forge-invocation-token-key-id":
      return "Forge Invocation Token is missing a key ID";
    case "unknown-forge-invocation-token-key":
      return "Forge Invocation Token signing key is unknown";
    case "expired-forge-invocation-token":
      return "Forge Invocation Token has expired";
    case "forbidden-forge-invocation-token-claims":
      return "Forge Invocation Token claims are not permitted";
    case "untrusted-forge-app":
      return "Forge Invocation Token was issued for a different Forge app";
    case "forge-environment-not-allowed":
      return "Forge Invocation Token environment is not allowed";
    case "forge-installation-not-allowed":
      return "Forge Invocation Token installation is not allowed";
    case "isolated-cloud-label-not-allowed":
      return "Forge Invocation Token Isolated Cloud label is not allowed";
    case "replayed-forge-invocation-token":
      return "Forge Invocation Token failed the replay check";
    case "invalid-forge-invocation-token-signature":
      return "Forge Invocation Token signature is invalid";
    case "missing-or-malformed-authorization":
      return "Missing or malformed Authorization header";
    case "malformed-forge-invocation-token":
      return "Forge Invocation Token is not a well-formed JWT";
    case "missing-expected-audience":
      return "Unable to determine the expected audience";
    case "forge-invocation-token-rejected":
      return "Forge Invocation Token verification failed";
    case "verification-infrastructure-failure":
      return "Forge Invocation Token verification could not complete";
    case "unexpected-verification-failure":
      return "Forge Invocation Token verification failed unexpectedly";
  }
}

const GENERIC_AUTHENTICATION_REJECTED_BODY: ProblemDetails = {
  type: "https://httpstatuses.io/401",
  title: "Unauthorized",
  status: 401,
  detail: "Forge Remote authentication failed",
};

function toOutcomeReason(
  status: 401 | 500 | 502,
): RemoteAuthenticationFailureOutcome["reason"] {
  switch (status) {
    case 401:
      return "authentication-rejected";
    case 502:
      return "verification-unavailable";
    case 500:
      return "verification-failed";
  }
}

function remoteAuthenticationFailure(
  kind: RemoteAuthenticationFailureKind,
): Result<never, RemoteAuthenticationFailure> {
  const status = toProblemStatus(kind);
  const problem = StandardError.getOrDefault(status)
    .error(toProblemMessage(kind))
    ._unsafeUnwrapErr();
  return err({
    kind,
    problem,
    response: {
      status,
      body: status === 401 ? GENERIC_AUTHENTICATION_REJECTED_BODY : problem,
    },
    outcome: {
      event: "remote.auth.rejected",
      reason: toOutcomeReason(status),
      status,
      failure: kind,
    },
  });
}

export function unsupportedForgeInvocationTokenAlgorithm(): Result<
  never,
  RemoteAuthenticationFailure
> {
  return remoteAuthenticationFailure(
    "unsupported-forge-invocation-token-algorithm",
  );
}

export function missingForgeInvocationTokenKeyId(): Result<
  never,
  RemoteAuthenticationFailure
> {
  return remoteAuthenticationFailure("missing-forge-invocation-token-key-id");
}

export function missingOrMalformedAuthorization(): Result<
  never,
  RemoteAuthenticationFailure
> {
  return remoteAuthenticationFailure("missing-or-malformed-authorization");
}

export function malformedForgeInvocationToken(): Result<
  never,
  RemoteAuthenticationFailure
> {
  return remoteAuthenticationFailure("malformed-forge-invocation-token");
}

export function missingExpectedAudience(): Result<
  never,
  RemoteAuthenticationFailure
> {
  return remoteAuthenticationFailure("missing-expected-audience");
}

export function forbiddenForgeInvocationTokenClaims(): Result<
  never,
  RemoteAuthenticationFailure
> {
  return remoteAuthenticationFailure("forbidden-forge-invocation-token-claims");
}

export function untrustedForgeApp(): Result<
  never,
  RemoteAuthenticationFailure
> {
  return remoteAuthenticationFailure("untrusted-forge-app");
}

export function forgeEnvironmentNotAllowed(): Result<
  never,
  RemoteAuthenticationFailure
> {
  return remoteAuthenticationFailure("forge-environment-not-allowed");
}

export function forgeInstallationNotAllowed(): Result<
  never,
  RemoteAuthenticationFailure
> {
  return remoteAuthenticationFailure("forge-installation-not-allowed");
}

export function isolatedCloudLabelNotAllowed(): Result<
  never,
  RemoteAuthenticationFailure
> {
  return remoteAuthenticationFailure("isolated-cloud-label-not-allowed");
}

export function replayedForgeInvocationToken(): Result<
  never,
  RemoteAuthenticationFailure
> {
  return remoteAuthenticationFailure("replayed-forge-invocation-token");
}

export function unexpectedVerificationFailure(): Result<
  never,
  RemoteAuthenticationFailure
> {
  return remoteAuthenticationFailure("unexpected-verification-failure");
}

export function verificationFailureFromError(
  error: unknown,
): Result<never, RemoteAuthenticationFailure> {
  if (
    error instanceof jose.errors.JWTExpired ||
    (error instanceof jose.errors.JWTClaimValidationFailed &&
      error.claim === "exp")
  ) {
    return remoteAuthenticationFailure("expired-forge-invocation-token");
  }
  if (
    error instanceof jose.errors.JWTClaimValidationFailed &&
    error.claim === "aud"
  ) {
    return untrustedForgeApp();
  }
  if (error instanceof jose.errors.JWTClaimValidationFailed) {
    return forbiddenForgeInvocationTokenClaims();
  }
  if (error instanceof jose.errors.JWSSignatureVerificationFailed) {
    return remoteAuthenticationFailure(
      "invalid-forge-invocation-token-signature",
    );
  }
  if (error instanceof jose.errors.JWKSNoMatchingKey) {
    return remoteAuthenticationFailure("unknown-forge-invocation-token-key");
  }
  if (isAuthRejection(error)) {
    return remoteAuthenticationFailure("forge-invocation-token-rejected");
  }
  if (
    error instanceof JwksRetrievalError ||
    error instanceof jose.errors.JWKSTimeout ||
    error instanceof jose.errors.JWKSInvalid
  ) {
    return remoteAuthenticationFailure("verification-infrastructure-failure");
  }
  return unexpectedVerificationFailure();
}
