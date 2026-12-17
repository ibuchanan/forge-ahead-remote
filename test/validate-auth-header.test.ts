import * as jose from "jose";
import { afterEach, describe, expect, it, vi } from "vitest";
import { validateAuthHeader } from "../src/index";
import {
  createUnsignedJwt,
  generateTestKeyPair,
  signTestJwt,
  OTHER_TEST_APP_ID,
  tamperSignature,
  TEST_APP_ID,
} from "./jwt-test-helpers";

afterEach(() => {
  vi.unstubAllGlobals();
});

function expectProblem(
  result: Awaited<ReturnType<typeof validateAuthHeader>>,
  expected: { status: number; detail: string },
): void {
  expect(result.isErr()).toBe(true);
  expect(result._unsafeUnwrapErr()).toEqual(expect.objectContaining(expected));
}

describe("validateAuthHeader", () => {
  it("returns a 401 Problem Details result when the header is missing", async () => {
    const result = await validateAuthHeader({});

    expectProblem(result, {
      status: 401,
      detail: "Missing or malformed Authorization header",
    });
  });

  it("returns a 401 Problem Details result when the header is not a Bearer token", async () => {
    const result = await validateAuthHeader({ authorization: "Basic abc123" });

    expectProblem(result, {
      status: 401,
      detail: "Missing or malformed Authorization header",
    });
  });

  it("returns a 401 Problem Details result when the Bearer token is empty", async () => {
    const result = await validateAuthHeader({ authorization: "Bearer " });

    expectProblem(result, {
      status: 401,
      detail: "Missing or malformed Authorization header",
    });
  });

  it("returns a 401 Problem Details result when the Bearer token is not a well-formed JWT", async () => {
    const result = await validateAuthHeader({
      authorization: "Bearer not-a-jwt",
    });

    expectProblem(result, {
      status: 401,
      detail: "Forge Invocation Token is not a well-formed JWT",
    });
  });

  it("returns a 401 Problem Details result before verification when no audience can be determined", async () => {
    const keyPair = await generateTestKeyPair("test-kid");
    const token = await signTestJwt(keyPair, { sub: "user-1" });

    const result = await validateAuthHeader({
      authorization: `Bearer ${token}`,
    });

    expectProblem(result, {
      status: 401,
      detail: "Unable to determine the expected audience",
    });
  });

  it("returns ok(payload) for a valid Forge Invocation Token with an injected key store", async () => {
    const keyPair = await generateTestKeyPair("test-kid");
    const token = await signTestJwt(
      keyPair,
      { sub: "user-1", app: { id: TEST_APP_ID } },
      { audience: TEST_APP_ID, issuer: "forge/invocation-token" },
    );

    const result = await validateAuthHeader({
      authorization: `Bearer ${token}`,
      audience: TEST_APP_ID,
      jwks: keyPair.jwks,
    });

    expect(result.isOk()).toBe(true);
    expect(result._unsafeUnwrap().sub).toBe("user-1");
  });

  it("verifies using an injected static jwksUrl when no jwks store is supplied", async () => {
    const keyPair = await generateTestKeyPair("test-kid");
    const token = await signTestJwt(
      keyPair,
      { sub: "user-1", app: { id: TEST_APP_ID } },
      { audience: TEST_APP_ID, issuer: "forge/invocation-token" },
    );
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ keys: [keyPair.publicJwk] }), {
            status: 200,
            headers: { "content-type": "application/json" },
          }),
      ),
    );

    const result = await validateAuthHeader({
      authorization: `Bearer ${token}`,
      audience: TEST_APP_ID,
      jwksUrl: "https://example.test/.well-known/jwks.json",
    });

    expect(result.isOk()).toBe(true);
    expect(result._unsafeUnwrap().sub).toBe("user-1");
  });

  it("enforces the default max token age and honors a configured age", async () => {
    const keyPair = await generateTestKeyPair("test-kid");
    const issuedAt = Math.floor(Date.now() / 1000) - 30;
    const token = await signTestJwt(
      keyPair,
      { app: { id: TEST_APP_ID }, iat: issuedAt, nbf: issuedAt },
      { audience: TEST_APP_ID, issuer: "forge/invocation-token" },
    );
    const input = {
      authorization: `Bearer ${token}`,
      audience: TEST_APP_ID,
      jwks: keyPair.jwks,
    };

    expectProblem(await validateAuthHeader(input), {
      status: 401,
      detail: "Forge Invocation Token has expired",
    });
    expect(
      (await validateAuthHeader({ ...input, maxTokenAge: 60 })).isOk(),
    ).toBe(true);
  });

  it("returns a 401 Problem Details result for an expired token", async () => {
    const keyPair = await generateTestKeyPair("test-kid");
    const issuedAt = Math.floor(Date.now() / 1000) - 10;
    const token = await signTestJwt(
      keyPair,
      {
        app: { id: TEST_APP_ID },
        iat: issuedAt,
        nbf: issuedAt,
        exp: issuedAt + 5,
      },
      { audience: TEST_APP_ID, issuer: "forge/invocation-token" },
    );

    const result = await validateAuthHeader({
      authorization: `Bearer ${token}`,
      audience: TEST_APP_ID,
      jwks: keyPair.jwks,
    });

    expectProblem(result, {
      status: 401,
      detail: "Forge Invocation Token has expired",
    });
  });

  it("rejects a FIT whose audience differs from the configured app ID", async () => {
    const keyPair = await generateTestKeyPair("test-kid");
    const token = await signTestJwt(
      keyPair,
      { app: { id: OTHER_TEST_APP_ID } },
      { audience: TEST_APP_ID, issuer: "forge/invocation-token" },
    );

    const result = await validateAuthHeader({
      authorization: `Bearer ${token}`,
      audience: OTHER_TEST_APP_ID,
      jwks: keyPair.jwks,
    });

    expectProblem(result, {
      status: 401,
      detail: "Forge Invocation Token claims are not permitted",
    });
  });

  it("returns a 401 Problem Details result for a mismatched issuer using the default", async () => {
    const keyPair = await generateTestKeyPair("test-kid");
    const token = await signTestJwt(
      keyPair,
      { sub: "user-1" },
      { audience: TEST_APP_ID, issuer: "unexpected-issuer" },
    );

    const result = await validateAuthHeader({
      authorization: `Bearer ${token}`,
      audience: TEST_APP_ID,
      jwks: keyPair.jwks,
    });

    expectProblem(result, {
      status: 401,
      detail: "Forge Invocation Token claims are not permitted",
    });
  });

  it("returns a 401 Problem Details result for a bad signature", async () => {
    const keyPair = await generateTestKeyPair("test-kid");
    const token = await signTestJwt(
      keyPair,
      { sub: "user-1" },
      { audience: TEST_APP_ID },
    );
    const tamperedToken = tamperSignature(token);

    const result = await validateAuthHeader({
      authorization: `Bearer ${tamperedToken}`,
      audience: TEST_APP_ID,
      jwks: keyPair.jwks,
    });

    expectProblem(result, {
      status: 401,
      detail: "Forge Invocation Token signature is invalid",
    });
  });

  it("returns a 401 Problem Details result for an unsigned token", async () => {
    const keyPair = await generateTestKeyPair("test-kid");
    const unsignedToken = createUnsignedJwt({
      sub: "user-1",
      aud: TEST_APP_ID,
    });

    const result = await validateAuthHeader({
      authorization: `Bearer ${unsignedToken}`,
      audience: TEST_APP_ID,
      jwks: keyPair.jwks,
    });

    expectProblem(result, {
      status: 401,
      detail: "Forge Invocation Token uses an unsupported signing algorithm",
    });
  });

  it.each([
    [
      new Error("network unreachable"),
      500,
      "Forge Invocation Token verification failed unexpectedly",
    ],
    [
      new TypeError("resolver bug"),
      500,
      "Forge Invocation Token verification failed unexpectedly",
    ],
    [
      new jose.errors.JOSEError("unexpected JOSE error"),
      500,
      "Forge Invocation Token verification failed unexpectedly",
    ],
    [
      new jose.errors.JWKSTimeout(),
      502,
      "Forge Invocation Token verification could not complete",
    ],
    [
      new jose.errors.JWKSInvalid(),
      502,
      "Forge Invocation Token verification could not complete",
    ],
    [
      new jose.errors.JWKSNoMatchingKey(),
      401,
      "Forge Invocation Token signing key is unknown",
    ],
  ] as const)(
    "classifies resolver error %s as %i",
    async (error, status, detail) => {
      const keyPair = await generateTestKeyPair("test-kid");
      const token = await signTestJwt(
        keyPair,
        { sub: "user-1" },
        { audience: TEST_APP_ID },
      );
      const result = await validateAuthHeader({
        authorization: `Bearer ${token}`,
        audience: TEST_APP_ID,
        jwks: async () => {
          throw error;
        },
      });

      expectProblem(result, { status, detail });
    },
  );

  // Required by Forge Remote essentials, "Verifying remote requests".
  it.each([undefined, { id: OTHER_TEST_APP_ID }, { id: 123 }])(
    "rejects a FIT with matching audience but invalid verified app claim %o",
    async (app) => {
      const keyPair = await generateTestKeyPair("test-kid");
      const token = await signTestJwt(
        keyPair,
        { app },
        {
          audience: TEST_APP_ID,
          issuer: "forge/invocation-token",
        },
      );

      const result = await validateAuthHeader({
        authorization: `Bearer ${token}`,
        audience: TEST_APP_ID,
        jwks: keyPair.jwks,
      });

      expectProblem(result, {
        status: 401,
        detail: "Forge Invocation Token claims are not permitted",
      });
    },
  );

  it.each([
    ["no trusted app ID configured", {}],
    ["no trusted app lookup match", { deriveAudience: () => undefined }],
  ] as const)("rejects a FIT with %s", async (_scenario, options) => {
    const keyPair = await generateTestKeyPair("test-kid");
    const token = await signTestJwt(
      keyPair,
      { app: { id: TEST_APP_ID } },
      {
        audience: TEST_APP_ID,
        issuer: "forge/invocation-token",
      },
    );
    const jwks = vi.fn(keyPair.jwks);
    const result = await validateAuthHeader({
      ...options,
      authorization: `Bearer ${token}`,
      jwks,
    });

    expectProblem(result, {
      status: 401,
      detail: "Unable to determine the expected audience",
    });
    expect(jwks).not.toHaveBeenCalled();
  });

  it("returns the verified payload when both app identity claims match", async () => {
    const keyPair = await generateTestKeyPair("test-kid");
    const token = await signTestJwt(
      keyPair,
      { app: { id: TEST_APP_ID } },
      {
        audience: TEST_APP_ID,
        issuer: "forge/invocation-token",
      },
    );

    const result = await validateAuthHeader({
      authorization: `Bearer ${token}`,
      audience: TEST_APP_ID,
      jwks: keyPair.jwks,
    });

    expect(result._unsafeUnwrap().app).toEqual({ id: TEST_APP_ID });
  });

  it("verifies a FIT against an audience from a trusted lookup", async () => {
    const keyPair = await generateTestKeyPair("test-kid");
    const token = await signTestJwt(
      keyPair,
      { sub: "user-1", app: { id: OTHER_TEST_APP_ID } },
      { audience: OTHER_TEST_APP_ID, issuer: "forge/invocation-token" },
    );
    const trustedAppIdsBySubject = new Map([["user-1", OTHER_TEST_APP_ID]]);

    const result = await validateAuthHeader({
      authorization: `Bearer ${token}`,
      jwks: keyPair.jwks,
      deriveAudience: ({ sub }) =>
        typeof sub === "string" ? trustedAppIdsBySubject.get(sub) : undefined,
    });

    expect(result.isOk()).toBe(true);
  });

  it("rejects malformed configuration returned by a trusted audience lookup", async () => {
    const keyPair = await generateTestKeyPair("test-kid");
    const token = await signTestJwt(keyPair, {});
    const jwks = vi.fn(keyPair.jwks);

    await expect(
      validateAuthHeader({
        authorization: `Bearer ${token}`,
        deriveAudience: () => "not-an-app-id",
        jwks,
      }),
    ).rejects.toThrow(/app ID/);
    expect(jwks).not.toHaveBeenCalled();
  });

  it("prefers an explicit audience over deriveAudience", async () => {
    const keyPair = await generateTestKeyPair("test-kid");
    const token = await signTestJwt(
      keyPair,
      { sub: "user-1", app: { id: OTHER_TEST_APP_ID } },
      { audience: OTHER_TEST_APP_ID, issuer: "forge/invocation-token" },
    );
    const deriveAudience = vi.fn(() => TEST_APP_ID);

    const result = await validateAuthHeader({
      authorization: `Bearer ${token}`,
      jwks: keyPair.jwks,
      audience: OTHER_TEST_APP_ID,
      deriveAudience,
    });

    expect(result.isOk()).toBe(true);
    expect(deriveAudience).not.toHaveBeenCalled();
  });

  it("passes the unverified decoded payload to deriveAudience", async () => {
    const keyPair = await generateTestKeyPair("test-kid");
    const token = await signTestJwt(
      keyPair,
      { sub: "user-1", app: { id: TEST_APP_ID } },
      { audience: TEST_APP_ID, issuer: "forge/invocation-token" },
    );
    const deriveAudience = vi.fn(() => TEST_APP_ID);

    const result = await validateAuthHeader({
      authorization: `Bearer ${token}`,
      jwks: keyPair.jwks,
      deriveAudience,
    });

    expect(result.isOk()).toBe(true);
    expect(deriveAudience).toHaveBeenCalledWith(
      expect.objectContaining({ sub: "user-1", app: { id: TEST_APP_ID } }),
    );
  });

  it("rejects a custom issuer despite a legacy override", async () => {
    const keyPair = await generateTestKeyPair("test-kid");
    const token = await signTestJwt(
      keyPair,
      { sub: "user-1", app: { id: TEST_APP_ID } },
      { audience: TEST_APP_ID, issuer: "custom-issuer" },
    );

    const options = {
      authorization: `Bearer ${token}`,
      audience: TEST_APP_ID,
      jwks: keyPair.jwks,
      issuer: "custom-issuer",
    };
    const result = await validateAuthHeader(options);

    expectProblem(result, {
      status: 401,
      detail: "Forge Invocation Token claims are not permitted",
    });
  });

  it("rejects an ES256 token without selecting a matching EC JWKS key", async () => {
    const { publicKey, privateKey } = await jose.generateKeyPair("ES256");
    const publicJwk = await jose.exportJWK(publicKey);
    publicJwk.kid = "ec-key";
    publicJwk.alg = "ES256";
    const token = await new jose.SignJWT({ sub: "user-1" })
      .setProtectedHeader({ alg: "ES256", kid: "ec-key" })
      .setAudience(TEST_APP_ID)
      .setIssuer("forge/invocation-token")
      .setIssuedAt()
      .setExpirationTime("1h")
      .sign(privateKey);
    let jwksSelected = false;
    const jwks = async () => {
      jwksSelected = true;
      return jose.importJWK(publicJwk, "ES256");
    };

    const result = await validateAuthHeader({
      authorization: `Bearer ${token}`,
      audience: TEST_APP_ID,
      jwks,
    });

    expectProblem(result, {
      status: 401,
      detail: "Forge Invocation Token uses an unsupported signing algorithm",
    });
    expect(jwksSelected).toBe(false);
  });

  it("distinguishes an unknown JWKS key from an invalid signature", async () => {
    const trustedKeyPair = await generateTestKeyPair("trusted-kid");
    const unknownKeyPair = await generateTestKeyPair("unknown-kid");
    const token = await signTestJwt(
      unknownKeyPair,
      { sub: "user-1" },
      { audience: TEST_APP_ID, issuer: "forge/invocation-token" },
    );

    const result = await validateAuthHeader({
      authorization: `Bearer ${token}`,
      audience: TEST_APP_ID,
      jwks: trustedKeyPair.jwks,
    });

    expectProblem(result, {
      status: 401,
      detail: "Forge Invocation Token signing key is unknown",
    });
  });

  it("rejects an RS256 FIT without a key ID before selecting a JWKS key", async () => {
    const keyPair = await generateTestKeyPair("test-kid");
    const token = await new jose.SignJWT({ sub: "user-1" })
      .setProtectedHeader({ alg: "RS256" })
      .setAudience(TEST_APP_ID)
      .setIssuer("forge/invocation-token")
      .setIssuedAt()
      .setExpirationTime("1h")
      .sign(keyPair.privateKey);
    let jwksSelected = false;
    const jwks = async () => {
      jwksSelected = true;
      return jose.importJWK(keyPair.publicJwk, "RS256");
    };

    const result = await validateAuthHeader({
      authorization: `Bearer ${token}`,
      audience: TEST_APP_ID,
      jwks,
    });

    expectProblem(result, {
      status: 401,
      detail: "Forge Invocation Token is missing a key ID",
    });
    expect(jwksSelected).toBe(false);
  });

  it("selects the matching RSA key from a multi-key JWKS", async () => {
    const matchingKeyPair = await generateTestKeyPair("matching-kid");
    const otherKeyPair = await generateTestKeyPair("other-kid");
    const token = await signTestJwt(
      matchingKeyPair,
      { sub: "user-1", app: { id: TEST_APP_ID } },
      { audience: TEST_APP_ID, issuer: "forge/invocation-token" },
    );
    const jwks = jose.createLocalJWKSet({
      keys: [otherKeyPair.publicJwk, matchingKeyPair.publicJwk],
    });

    const result = await validateAuthHeader({
      authorization: `Bearer ${token}`,
      audience: TEST_APP_ID,
      jwks,
    });

    expect(result.isOk()).toBe(true);
    expect(result._unsafeUnwrap().sub).toBe("user-1");
  });
});
