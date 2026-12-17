import { afterEach, describe, expect, it, vi } from "vitest";
import {
  toHttpAuthFailureResponse,
  validateForgeRemoteRequest,
} from "../src/index";
import { createRemoteAuthRejectedRecord } from "../src/logging";
import {
  TEST_APP_ID,
  generateTestKeyPair,
  signTestJwt,
} from "./jwt-test-helpers";

afterEach(() => {
  vi.unstubAllGlobals();
});

function expectProblem(
  result: Awaited<ReturnType<typeof validateForgeRemoteRequest>>,
  expected: { status: number; detail: string },
): void {
  expect(result.isErr()).toBe(true);
  expect(result._unsafeUnwrapErr()).toEqual(expect.objectContaining(expected));
}

describe("toHttpAuthFailureResponse", () => {
  it("returns the same 401 body for different rejections but keeps their reasons in logs", async () => {
    const missing = await validateForgeRemoteRequest({ headers: {} });
    const malformed = await validateForgeRemoteRequest({
      headers: { authorization: "Bearer not-a-jwt" },
    });
    const missingProblem = missing._unsafeUnwrapErr();
    const malformedProblem = malformed._unsafeUnwrapErr();
    const missingResponse = toHttpAuthFailureResponse(missingProblem);

    expect(missingResponse).toEqual({
      status: 401,
      body: {
        type: "https://httpstatuses.io/401",
        title: "Unauthorized",
        status: 401,
        detail: "Forge Remote authentication failed",
      },
    });
    expect(toHttpAuthFailureResponse(malformedProblem)).toEqual(
      missingResponse,
    );
    expect(
      createRemoteAuthRejectedRecord({ problem: missingProblem }).problem
        .detail,
    ).toBe("Missing or malformed Authorization header");
    expect(
      createRemoteAuthRejectedRecord({ problem: malformedProblem }).problem
        .detail,
    ).toBe("Forge Invocation Token is not a well-formed JWT");
  });
});

describe("validateForgeRemoteRequest", () => {
  it("rejects malformed explicit configuration before reading the request", async () => {
    await expect(
      validateForgeRemoteRequest({ headers: {}, audience: "" }),
    ).rejects.toThrow(/app ID/);
  });
  it("returns a ForgeRemoteContext for a valid request with no forwarded tokens", async () => {
    const keyPair = await generateTestKeyPair("test-kid");
    const token = await signTestJwt(
      keyPair,
      { sub: "user-1", app: { id: TEST_APP_ID } },
      { audience: TEST_APP_ID, issuer: "forge/invocation-token" },
    );

    const result = await validateForgeRemoteRequest({
      headers: { authorization: `Bearer ${token}` },
      audience: TEST_APP_ID,
      jwks: keyPair.jwks,
    });

    expect(result.isOk()).toBe(true);
    const context = result._unsafeUnwrap();
    expect(context.fit.sub).toBe("user-1");
    expect(context.verification).toEqual({
      audience: TEST_APP_ID,
      issuer: "forge/invocation-token",
    });
    expect(context.forwardedTokens).toBeUndefined();
  });

  it("accepts first use and rejects reuse through the replay check", async () => {
    const keyPair = await generateTestKeyPair("test-kid");
    const exp = Math.floor(Date.now() / 1000) + 60;
    const token = await signTestJwt(
      keyPair,
      { app: { id: TEST_APP_ID }, jti: "single-use-fit", exp },
      { audience: TEST_APP_ID },
    );
    const seen = new Set<string>();
    const checkReplay = vi.fn(async (jti: string, _expiresAt: number) => {
      if (seen.has(jti)) return false;
      seen.add(jti);
      return true;
    });
    const input = {
      headers: { authorization: `Bearer ${token}` },
      audience: TEST_APP_ID,
      jwks: keyPair.jwks,
      checkReplay,
    };

    expect((await validateForgeRemoteRequest(input)).isOk()).toBe(true);
    expectProblem(await validateForgeRemoteRequest(input), {
      status: 401,
      detail: "Forge Invocation Token claims are not permitted",
    });
    expect(checkReplay.mock.calls).toEqual([
      ["single-use-fit", exp],
      ["single-use-fit", exp],
    ]);
  });

  it("fails closed when the replay callback rejects, without exposing its error", async () => {
    const keyPair = await generateTestKeyPair("test-kid");
    const token = await signTestJwt(
      keyPair,
      { app: { id: TEST_APP_ID } },
      { audience: TEST_APP_ID },
    );
    // Callback errors must not be classified as JWT errors based on their shape.
    const storeError = Object.assign(new Error("Replay store unavailable"), {
      code: "ERR_JWT_EXPIRED",
    });
    const result = await validateForgeRemoteRequest({
      headers: { authorization: `Bearer ${token}` },
      audience: TEST_APP_ID,
      jwks: keyPair.jwks,
      checkReplay: async () => {
        throw storeError;
      },
    });

    expectProblem(result, {
      status: 500,
      detail: "Forge Invocation Token verification failed unexpectedly",
    });
  });

  it("rejects a verified development FIT when only production is allowed", async () => {
    const keyPair = await generateTestKeyPair("test-kid");
    const token = await signTestJwt(
      keyPair,
      { app: { id: TEST_APP_ID, environment: { type: "DEVELOPMENT" } } },
      { audience: TEST_APP_ID },
    );

    const result = await validateForgeRemoteRequest({
      headers: { authorization: `Bearer ${token}` },
      audience: TEST_APP_ID,
      jwks: keyPair.jwks,
      allowedEnvironmentTypes: ["PRODUCTION"],
    });

    expectProblem(result, {
      status: 401,
      detail: "Forge Invocation Token claims are not permitted",
    });
  });

  it("rejects a verified FIT for an installation outside the allow-list", async () => {
    const keyPair = await generateTestKeyPair("test-kid");
    const token = await signTestJwt(
      keyPair,
      { app: { id: TEST_APP_ID, installationId: "installation-a" } },
      { audience: TEST_APP_ID },
    );

    const result = await validateForgeRemoteRequest({
      headers: { authorization: `Bearer ${token}` },
      audience: TEST_APP_ID,
      jwks: keyPair.jwks,
      allowedInstallationIds: ["installation-b"],
    });

    expectProblem(result, {
      status: 401,
      detail: "Forge Invocation Token claims are not permitted",
    });
  });

  it.each([
    ["without a policy", {}],
    [
      "with both lists matching",
      {
        allowedEnvironmentTypes: ["PRODUCTION"],
        allowedInstallationIds: ["installation-a"],
      },
    ],
  ] as const)(
    "exposes the verified environment and installation %s",
    async (_scenario, policy) => {
      const keyPair = await generateTestKeyPair("test-kid");
      const app = {
        id: TEST_APP_ID,
        environment: { type: "PRODUCTION" },
        installationId: "installation-a",
      };
      const token = await signTestJwt(
        keyPair,
        { app },
        { audience: TEST_APP_ID },
      );

      const result = await validateForgeRemoteRequest({
        headers: { authorization: `Bearer ${token}` },
        audience: TEST_APP_ID,
        jwks: keyPair.jwks,
        ...policy,
      });

      expect(result._unsafeUnwrap().fit.app).toEqual(app);
    },
  );

  it.each([
    ["environment", { allowedEnvironmentTypes: ["PRODUCTION"] }],
    ["installation", { allowedInstallationIds: ["installation-a"] }],
  ] as const)(
    "rejects a FIT missing its %s when restricted",
    async (_claim, policy) => {
      const keyPair = await generateTestKeyPair("test-kid");
      const token = await signTestJwt(
        keyPair,
        { app: { id: TEST_APP_ID } },
        { audience: TEST_APP_ID },
      );

      const result = await validateForgeRemoteRequest({
        headers: { authorization: `Bearer ${token}` },
        audience: TEST_APP_ID,
        jwks: keyPair.jwks,
        ...policy,
      });

      expectProblem(result, {
        status: 401,
        detail: "Forge Invocation Token claims are not permitted",
      });
    },
  );

  it("maps forwarded system and user token headers to normalized token objects", async () => {
    const keyPair = await generateTestKeyPair("test-kid");
    const token = await signTestJwt(
      keyPair,
      { sub: "user-1", app: { id: TEST_APP_ID } },
      { audience: TEST_APP_ID, issuer: "forge/invocation-token" },
    );

    const result = await validateForgeRemoteRequest({
      headers: {
        authorization: `Bearer ${token}`,
        appSystemToken: "system-token-value",
        appUserToken: "user-token-value",
      },
      audience: TEST_APP_ID,
      jwks: keyPair.jwks,
    });

    expect(result.isOk()).toBe(true);
    const tokens = result._unsafeUnwrap().forwardedTokens;
    expect(tokens?.system?.token).toBe("system-token-value");
    expect(tokens?.user?.token).toBe("user-token-value");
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

    const result = await validateForgeRemoteRequest({
      headers: { authorization: `Bearer ${token}` },
      audience: TEST_APP_ID,
      jwksUrl: "https://example.test/.well-known/jwks.json",
    });

    expect(result.isOk()).toBe(true);
    expect(result._unsafeUnwrap().fit.sub).toBe("user-1");
  });

  it("returns a 401 Problem Details result through the same path as validateAuthHeader", async () => {
    const result = await validateForgeRemoteRequest({
      headers: {},
      audience: TEST_APP_ID,
    });

    expectProblem(result, {
      status: 401,
      detail: "Missing or malformed Authorization header",
    });
  });

  it.each([
    ["network failure", () => Promise.reject(new TypeError("fetch failed"))],
    ["upstream HTTP error", () => new Response(null, { status: 503 })],
    ["unreadable JWKS JSON", () => new Response("not JSON")],
    ["malformed JWKS object", () => Response.json({})],
  ] as const)(
    "returns 502 for %s during JWKS retrieval",
    async (_, fetchJwks) => {
      const keyPair = await generateTestKeyPair("test-kid");
      const token = await signTestJwt(
        keyPair,
        { sub: "user-1" },
        { audience: TEST_APP_ID },
      );
      vi.stubGlobal("fetch", fetchJwks);

      const result = await validateForgeRemoteRequest({
        headers: { authorization: `Bearer ${token}` },
        audience: TEST_APP_ID,
        jwksUrl: "https://failed-fetch.example.test/jwks.json",
      });

      expectProblem(result, {
        status: 502,
        detail: "Forge Invocation Token verification could not complete",
      });
    },
  );
});
