import * as jose from "jose";
import { describe, expect, it } from "vitest";
import {
  createForgeRemoteRequestValidator,
  type ForgeRemoteRequestHeaderRecord,
  type ForgeRemoteRequestValidatorOptions,
  type RemoteAuthenticationFailureKind,
} from "../src/index";
import {
  createUnsignedJwt,
  generateTestKeyPair,
  OTHER_TEST_APP_ID,
  signTestJwt,
  TEST_APP_ID,
  tamperSignature,
} from "./jwt-test-helpers";

/** The one place diagnostic messages are pinned; other tests match on kind. */
const DIAGNOSTIC_DETAILS: Record<RemoteAuthenticationFailureKind, string> = {
  "missing-or-malformed-authorization":
    "Missing or malformed Authorization header",
  "malformed-forge-invocation-token":
    "Forge Invocation Token is not a well-formed JWT",
  "unsupported-forge-invocation-token-algorithm":
    "Forge Invocation Token uses an unsupported signing algorithm",
  "missing-forge-invocation-token-key-id":
    "Forge Invocation Token is missing a key ID",
  "missing-expected-audience": "Unable to determine the expected audience",
  "isolated-cloud-label-not-allowed":
    "Forge Invocation Token Isolated Cloud label is not allowed",
  "unknown-forge-invocation-token-key":
    "Forge Invocation Token signing key is unknown",
  "invalid-forge-invocation-token-signature":
    "Forge Invocation Token signature is invalid",
  "expired-forge-invocation-token": "Forge Invocation Token has expired",
  "forbidden-forge-invocation-token-claims":
    "Forge Invocation Token claims are not permitted",
  "untrusted-forge-app":
    "Forge Invocation Token was issued for a different Forge app",
  "forge-environment-not-allowed":
    "Forge Invocation Token environment is not allowed",
  "forge-installation-not-allowed":
    "Forge Invocation Token installation is not allowed",
  "replayed-forge-invocation-token":
    "Forge Invocation Token failed the replay check",
  "forge-invocation-token-rejected":
    "Forge Invocation Token verification failed",
  "verification-infrastructure-failure":
    "Forge Invocation Token verification could not complete",
  "unexpected-verification-failure":
    "Forge Invocation Token verification failed unexpectedly",
};

const GENERIC_401_BODY = {
  type: "https://httpstatuses.io/401",
  title: "Unauthorized",
  status: 401,
  detail: "Forge Remote authentication failed",
};

interface FailureScenario {
  kind: RemoteAuthenticationFailureKind;
  status: 401 | 500 | 502;
  reason:
    | "authentication-rejected"
    | "verification-unavailable"
    | "verification-failed";
  arrange: () => Promise<{
    options: ForgeRemoteRequestValidatorOptions;
    headers: ForgeRemoteRequestHeaderRecord;
  }>;
}

async function trustedFit(
  payload: jose.JWTPayload = {},
  options: Partial<ForgeRemoteRequestValidatorOptions> = {},
): Promise<{
  options: ForgeRemoteRequestValidatorOptions;
  headers: ForgeRemoteRequestHeaderRecord;
}> {
  const keyPair = await generateTestKeyPair("test-kid");
  const token = await signTestJwt(
    keyPair,
    { app: { id: TEST_APP_ID }, ...payload },
    { audience: TEST_APP_ID },
  );
  return {
    options: { audience: TEST_APP_ID, jwks: keyPair.jwks, ...options },
    headers: { authorization: `Bearer ${token}` },
  };
}

async function withToken(
  token: string,
  options: ForgeRemoteRequestValidatorOptions = {},
): Promise<{
  options: ForgeRemoteRequestValidatorOptions;
  headers: ForgeRemoteRequestHeaderRecord;
}> {
  return { options, headers: { authorization: `Bearer ${token}` } };
}

const rejected = {
  status: 401,
  reason: "authentication-rejected",
} as const;

const FAILURE_SCENARIOS: FailureScenario[] = [
  {
    kind: "missing-or-malformed-authorization",
    ...rejected,
    arrange: async () => ({
      options: {},
      headers: { authorization: "Basic dXNlcjpwYXNz" },
    }),
  },
  {
    kind: "malformed-forge-invocation-token",
    ...rejected,
    arrange: () => withToken("not-a-jwt"),
  },
  {
    kind: "unsupported-forge-invocation-token-algorithm",
    ...rejected,
    arrange: () =>
      withToken(createUnsignedJwt({ app: { id: TEST_APP_ID } }), {
        audience: TEST_APP_ID,
      }),
  },
  {
    kind: "missing-forge-invocation-token-key-id",
    ...rejected,
    arrange: async () => {
      const keyPair = await generateTestKeyPair("test-kid");
      const token = await new jose.SignJWT({ app: { id: TEST_APP_ID } })
        .setProtectedHeader({ alg: "RS256" })
        .sign(keyPair.privateKey);
      return withToken(token, { audience: TEST_APP_ID, jwks: keyPair.jwks });
    },
  },
  {
    kind: "missing-expected-audience",
    ...rejected,
    arrange: async () => {
      const { headers } = await trustedFit();
      return { options: { deriveAudience: () => undefined }, headers };
    },
  },
  {
    kind: "isolated-cloud-label-not-allowed",
    ...rejected,
    arrange: () =>
      trustedFit(
        { icLabel: "ic-other" },
        {
          isolatedCloud: {
            jwksUrlTemplate: "https://{IC_LABEL}.example.com/jwks.json",
            allowedLabels: ["ic-trusted"],
          },
        },
      ),
  },
  {
    kind: "unknown-forge-invocation-token-key",
    ...rejected,
    arrange: async () => {
      const signer = await generateTestKeyPair("unknown-kid");
      const trusted = await generateTestKeyPair("test-kid");
      const token = await signTestJwt(
        signer,
        { app: { id: TEST_APP_ID } },
        { audience: TEST_APP_ID },
      );
      return withToken(token, { audience: TEST_APP_ID, jwks: trusted.jwks });
    },
  },
  {
    kind: "invalid-forge-invocation-token-signature",
    ...rejected,
    arrange: async () => {
      const { options, headers } = await trustedFit();
      const token = String(headers.authorization).slice("Bearer ".length);
      return withToken(tamperSignature(token), options);
    },
  },
  {
    kind: "expired-forge-invocation-token",
    ...rejected,
    arrange: () => trustedFit({ exp: Math.floor(Date.now() / 1000) - 60 }),
  },
  {
    kind: "forbidden-forge-invocation-token-claims",
    ...rejected,
    arrange: async () => {
      const keyPair = await generateTestKeyPair("test-kid");
      const token = await signTestJwt(
        keyPair,
        { app: { id: TEST_APP_ID } },
        { audience: TEST_APP_ID, issuer: "untrusted-issuer" },
      );
      return withToken(token, { audience: TEST_APP_ID, jwks: keyPair.jwks });
    },
  },
  {
    kind: "untrusted-forge-app",
    ...rejected,
    arrange: () => trustedFit({ app: { id: OTHER_TEST_APP_ID } }),
  },
  {
    kind: "untrusted-forge-app",
    ...rejected,
    arrange: async () => {
      const keyPair = await generateTestKeyPair("test-kid");
      const token = await signTestJwt(
        keyPair,
        { app: { id: TEST_APP_ID } },
        { audience: OTHER_TEST_APP_ID },
      );
      return withToken(token, { audience: TEST_APP_ID, jwks: keyPair.jwks });
    },
  },
  {
    kind: "forge-environment-not-allowed",
    ...rejected,
    arrange: () =>
      trustedFit(
        { app: { id: TEST_APP_ID, environment: { type: "DEVELOPMENT" } } },
        { allowedEnvironmentTypes: ["PRODUCTION"] },
      ),
  },
  {
    kind: "forge-installation-not-allowed",
    ...rejected,
    arrange: () =>
      trustedFit(
        { app: { id: TEST_APP_ID, installationId: "other-installation" } },
        { allowedInstallationIds: ["trusted-installation"] },
      ),
  },
  {
    kind: "forge-environment-not-allowed",
    ...rejected,
    arrange: () =>
      trustedFit(
        { app: { id: TEST_APP_ID } },
        { allowedEnvironmentTypes: ["PRODUCTION"] },
      ),
  },
  {
    kind: "forge-installation-not-allowed",
    ...rejected,
    arrange: () =>
      trustedFit(
        { app: { id: TEST_APP_ID } },
        { allowedInstallationIds: ["trusted-installation"] },
      ),
  },
  {
    kind: "replayed-forge-invocation-token",
    ...rejected,
    arrange: () => trustedFit({}, { checkReplay: () => false }),
  },
  {
    kind: "replayed-forge-invocation-token",
    ...rejected,
    arrange: () => trustedFit({ jti: "" }, { checkReplay: () => true }),
  },
  {
    kind: "forge-invocation-token-rejected",
    ...rejected,
    arrange: () =>
      trustedFit(
        {},
        {
          jwks: async () => {
            throw new jose.errors.JWKInvalid("Invalid key");
          },
        },
      ),
  },
  {
    kind: "verification-infrastructure-failure",
    status: 502,
    reason: "verification-unavailable",
    arrange: () =>
      trustedFit(
        {},
        {
          jwks: async () => {
            throw new jose.errors.JWKSTimeout();
          },
        },
      ),
  },
  {
    kind: "unexpected-verification-failure",
    status: 500,
    reason: "verification-failed",
    arrange: () =>
      trustedFit(
        {},
        {
          checkReplay: () => {
            throw new Error("Replay store unavailable");
          },
        },
      ),
  },
];

describe("createForgeRemoteRequestValidator failures", () => {
  it.each(FAILURE_SCENARIOS)(
    "$kind fails with $status and a $reason outcome",
    async ({ kind, status, reason, arrange }) => {
      const { options, headers } = await arrange();
      const validate = createForgeRemoteRequestValidator(options);

      const result = await validate(headers);

      expect(result.isErr()).toBe(true);
      const failure = result._unsafeUnwrapErr();
      expect(failure.kind).toBe(kind);
      expect(failure.problem.status).toBe(status);
      expect(failure.problem.detail).toBe(DIAGNOSTIC_DETAILS[kind]);
      expect(failure.response).toEqual({
        status,
        body: status === 401 ? GENERIC_401_BODY : failure.problem,
      });
      expect(failure.outcome).toEqual({
        event: "remote.auth.rejected",
        reason,
        status,
        failure: kind,
      });
    },
  );
});

describe("createForgeRemoteRequestValidator", () => {
  it("accepts a trusted FIT with its Forge Remote Context and an accepted outcome", async () => {
    const keyPair = await generateTestKeyPair("test-kid");
    const token = await signTestJwt(
      keyPair,
      { sub: "user-1", app: { id: TEST_APP_ID } },
      { audience: TEST_APP_ID },
    );
    const validate = createForgeRemoteRequestValidator({
      audience: TEST_APP_ID,
      jwks: keyPair.jwks,
    });

    const result = await validate({ authorization: `Bearer ${token}` });

    expect(result.isOk()).toBe(true);
    const { context, outcome } = result._unsafeUnwrap();
    expect(context.fit.sub).toBe("user-1");
    expect(context.verification).toEqual({
      audience: TEST_APP_ID,
      issuer: "forge/invocation-token",
    });
    expect(context.forwardedTokens).toBeUndefined();
    expect(outcome).toEqual({ event: "remote.auth.accepted" });
  });

  it("reads forwarded tokens from default headers, in any case, taking the first of repeated values", async () => {
    const keyPair = await generateTestKeyPair("test-kid");
    const token = await signTestJwt(
      keyPair,
      { app: { id: TEST_APP_ID } },
      { audience: TEST_APP_ID },
    );
    const validate = createForgeRemoteRequestValidator({
      audience: TEST_APP_ID,
      jwks: keyPair.jwks,
    });

    const result = await validate({
      Authorization: `Bearer ${token}`,
      "X-Forge-OAuth-System": "system-token",
      "x-forge-oauth-user": ["user-token", "ignored-user-token"],
    });

    const { forwardedTokens } = result._unsafeUnwrap().context;
    expect(forwardedTokens?.system?.kind).toBe("system");
    expect(forwardedTokens?.system?.token).toBe("system-token");
    expect(forwardedTokens?.user?.kind).toBe("user");
    expect(forwardedTokens?.user?.token).toBe("user-token");
  });

  it("reads forwarded tokens from configured header names instead of the defaults", async () => {
    const keyPair = await generateTestKeyPair("test-kid");
    const token = await signTestJwt(
      keyPair,
      { app: { id: TEST_APP_ID } },
      { audience: TEST_APP_ID },
    );
    const validate = createForgeRemoteRequestValidator({
      audience: TEST_APP_ID,
      jwks: keyPair.jwks,
      systemTokenHeader: "X-App-System",
      userTokenHeader: "x-app-user",
    });

    const result = await validate({
      authorization: `Bearer ${token}`,
      "x-app-system": "system-token",
      "X-App-User": "user-token",
      "x-forge-oauth-system": "default-system-token",
    });

    const { forwardedTokens } = result._unsafeUnwrap().context;
    expect(forwardedTokens?.system?.token).toBe("system-token");
    expect(forwardedTokens?.user?.token).toBe("user-token");
  });

  it("rejects invalid trust configuration at creation, before any request", () => {
    expect(() =>
      createForgeRemoteRequestValidator({ audience: "not-a-forge-app-id" }),
    ).toThrow(TypeError);
    expect(() =>
      createForgeRemoteRequestValidator({
        isolatedCloud: {
          jwksUrlTemplate: "https://example.com/jwks.json",
          allowedLabels: ["ic1"],
        },
      }),
    ).toThrow("Isolated Cloud JWKS template must include {IC_LABEL}");
  });
});
