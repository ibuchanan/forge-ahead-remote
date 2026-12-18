import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type RemoteAuthenticationFailureKind,
  validateForgeRemoteRequest,
} from "../src/index";
import {
  TEST_APP_ID,
  generateTestKeyPair,
  signTestJwt,
} from "./jwt-test-helpers";

afterEach(() => {
  vi.unstubAllGlobals();
});

function expectFailure(
  result: Awaited<ReturnType<typeof validateForgeRemoteRequest>>,
  kind: RemoteAuthenticationFailureKind,
  status: 401 | 500 | 502 = 401,
): void {
  expect(result.isErr()).toBe(true);
  const failure = result._unsafeUnwrapErr();
  expect(failure.kind).toBe(kind);
  expect(failure.response.status).toBe(status);
}

async function signValidToken(claims: Record<string, unknown> = {}): Promise<{
  token: string;
  jwks: Awaited<ReturnType<typeof generateTestKeyPair>>["jwks"];
}> {
  const keyPair = await generateTestKeyPair("test-kid");
  const token = await signTestJwt(
    keyPair,
    { sub: "user-1", app: { id: TEST_APP_ID }, ...claims },
    { audience: TEST_APP_ID, issuer: "forge/invocation-token" },
  );
  return { token, jwks: keyPair.jwks };
}

describe("validateForgeRemoteRequest context assembly", () => {
  it("returns a ForgeRemoteContext with the verified FIT and verification metadata", async () => {
    const { token, jwks } = await signValidToken();

    const result = await validateForgeRemoteRequest({
      headers: { authorization: `Bearer ${token}` },
      audience: TEST_APP_ID,
      jwks,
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

  it("reads forwarded system and user tokens from raw headers case-insensitively", async () => {
    const { token, jwks } = await signValidToken();

    const result = await validateForgeRemoteRequest({
      headers: {
        Authorization: `Bearer ${token}`,
        "X-Forge-OAuth-System": "system-token-value",
        "x-forge-oauth-user": ["user-token-value", "ignored-repeat"],
      },
      audience: TEST_APP_ID,
      jwks,
    });

    expect(result.isOk()).toBe(true);
    const tokens = result._unsafeUnwrap().forwardedTokens;
    expect(tokens?.system?.token).toBe("system-token-value");
    expect(tokens?.user?.token).toBe("user-token-value");
  });

  it("reads forwarded tokens from configured header names", async () => {
    const { token, jwks } = await signValidToken();

    const result = await validateForgeRemoteRequest({
      headers: {
        authorization: `Bearer ${token}`,
        "x-forge-oauth-system": "default-system-value",
        "x-custom-system": "custom-system-value",
        "x-custom-user": "custom-user-value",
      },
      audience: TEST_APP_ID,
      jwks,
      systemTokenHeader: "X-Custom-System",
      userTokenHeader: "x-custom-user",
    });

    expect(result.isOk()).toBe(true);
    const tokens = result._unsafeUnwrap().forwardedTokens;
    expect(tokens?.system?.token).toBe("custom-system-value");
    expect(tokens?.user?.token).toBe("custom-user-value");
  });

  it("does not retain raw request headers in the context", async () => {
    const { token, jwks } = await signValidToken();

    const result = await validateForgeRemoteRequest({
      headers: {
        authorization: `Bearer ${token}`,
        "x-forge-oauth-system": "system-token-value",
        "x-unrelated": "unrelated-value",
      },
      audience: TEST_APP_ID,
      jwks,
    });

    const context = result._unsafeUnwrap();
    expect(Object.keys(context).sort()).toEqual(
      ["fit", "forwardedTokens", "verification"].sort(),
    );
    const serialized = JSON.stringify(context);
    expect(serialized).not.toContain(token);
    expect(serialized).not.toContain("unrelated-value");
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
      const app = {
        id: TEST_APP_ID,
        environment: { type: "PRODUCTION" },
        installationId: "installation-a",
      };
      const { token, jwks } = await signValidToken({ app });

      const result = await validateForgeRemoteRequest({
        headers: { authorization: `Bearer ${token}` },
        audience: TEST_APP_ID,
        jwks,
        ...policy,
      });

      expect(result._unsafeUnwrap().fit.app).toEqual(app);
    },
  );
});

describe("validateForgeRemoteRequest failure delegation", () => {
  it("fails with the authorization failure kind when the header is missing", async () => {
    const result = await validateForgeRemoteRequest({
      headers: {},
      audience: TEST_APP_ID,
    });

    expectFailure(result, "missing-or-malformed-authorization");
  });

  it("accepts first use and rejects reuse through the replay check", async () => {
    const exp = Math.floor(Date.now() / 1000) + 60;
    const { token, jwks } = await signValidToken({
      jti: "single-use-fit",
      exp,
    });
    const seen = new Set<string>();
    const checkReplay = vi.fn(async (jti: string, _expiresAt: number) => {
      if (seen.has(jti)) return false;
      seen.add(jti);
      return true;
    });
    const input = {
      headers: { authorization: `Bearer ${token}` },
      audience: TEST_APP_ID,
      jwks,
      checkReplay,
    };

    expect((await validateForgeRemoteRequest(input)).isOk()).toBe(true);
    expectFailure(
      await validateForgeRemoteRequest(input),
      "replayed-forge-invocation-token",
    );
    expect(checkReplay.mock.calls).toEqual([
      ["single-use-fit", exp],
      ["single-use-fit", exp],
    ]);
  });

  it("rejects a verified development FIT when only production is allowed", async () => {
    const { token, jwks } = await signValidToken({
      app: { id: TEST_APP_ID, environment: { type: "DEVELOPMENT" } },
    });

    const result = await validateForgeRemoteRequest({
      headers: { authorization: `Bearer ${token}` },
      audience: TEST_APP_ID,
      jwks,
      allowedEnvironmentTypes: ["PRODUCTION"],
    });

    expectFailure(result, "forge-environment-not-allowed");
  });

  it("fails with a 502 infrastructure failure when JWKS retrieval fails", async () => {
    const { token } = await signValidToken();
    vi.stubGlobal("fetch", () => Promise.reject(new TypeError("fetch failed")));

    const result = await validateForgeRemoteRequest({
      headers: { authorization: `Bearer ${token}` },
      audience: TEST_APP_ID,
      jwksUrl: "https://failed-fetch.example.test/jwks.json",
    });

    expectFailure(result, "verification-infrastructure-failure", 502);
  });
});

describe("validateForgeRemoteRequest trust configuration", () => {
  it("throws a TypeError for invalid trust configuration when called", async () => {
    await expect(
      validateForgeRemoteRequest({ headers: {}, audience: "" }),
    ).rejects.toThrow(TypeError);
    await expect(
      validateForgeRemoteRequest({ headers: {}, audience: "" }),
    ).rejects.toThrow(/app ID/);
  });
});
