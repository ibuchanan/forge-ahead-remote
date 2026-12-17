import fastify from "fastify";
import { describe, expect, it, vi } from "vitest";
import type { ForgeRemoteContext } from "../src/context";
import { forgeRemoteAuthHook } from "../src/fastify";
import {
  generateTestKeyPair,
  signTestJwt,
  tamperSignature,
} from "./jwt-test-helpers";

const audience =
  "ari:cloud:ecosystem::app/70e84df8-f694-4d54-9621-7862fe3af739";

async function createSignedToken() {
  const keyPair = await generateTestKeyPair("test-kid");
  const token = await signTestJwt(
    keyPair,
    { sub: "user-1", app: { id: audience } },
    { audience, issuer: "forge/invocation-token" },
  );
  return { keyPair, token };
}

describe("forgeRemoteAuthHook", () => {
  it("attaches a verified ForgeRemoteContext to a protected route", async () => {
    const { keyPair, token } = await createSignedToken();
    const app = fastify();
    app.addHook(
      "onRequest",
      forgeRemoteAuthHook({ audience, jwks: keyPair.jwks }),
    );
    app.get("/protected", (request) => request.forgeRemoteContext);

    const response = await app.inject({
      method: "GET",
      url: "/protected",
      headers: {
        authorization: `Bearer ${token}`,
        "x-forge-oauth-system": "system-token",
        "x-forge-oauth-user": "user-token",
      },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      fit: { sub: "user-1" },
      forwardedTokens: {
        system: { kind: "system", token: "[REDACTED]" },
        user: { kind: "user", token: "[REDACTED]" },
      },
    });
    await app.close();
  });

  it("reports only acceptance before entering the protected handler", async () => {
    const { keyPair, token } = await createSignedToken();
    const app = fastify();
    const outcomes: unknown[] = [];
    app.addHook(
      "onRequest",
      forgeRemoteAuthHook({
        audience,
        jwks: keyPair.jwks,
        onAuthOutcome(outcome) {
          outcomes.push(outcome);
        },
      }),
    );
    app.get("/protected", (request) => ({
      outcomes,
      verifiedSubject: request.forgeRemoteContext?.fit.sub,
    }));

    const response = await app.inject({
      url: "/protected",
      headers: {
        authorization: `Bearer ${token}`,
        "x-forge-oauth-system": "system-token",
        "x-forge-oauth-user": "user-token",
      },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toStrictEqual({
      outcomes: [{ event: "remote.auth.accepted" }],
      verifiedSubject: "user-1",
    });
    expect(outcomes).toStrictEqual([{ event: "remote.auth.accepted" }]);
    await app.close();
  });

  it("returns the core authentication failure before invoking a protected route", async () => {
    const app = fastify();
    let routeWasCalled = false;
    app.addHook("onRequest", forgeRemoteAuthHook());
    app.get("/protected", () => {
      routeWasCalled = true;
      return { ok: true };
    });

    const response = await app.inject({ method: "GET", url: "/protected" });

    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({
      status: 401,
      title: "Unauthorized",
      detail: "Forge Remote authentication failed",
    });
    expect(routeWasCalled).toBe(false);
    await app.close();
  });

  it("reports only the 401 outcome before sending the unchanged response, even if the observer throws", async () => {
    const app = fastify();
    const outcomes: unknown[] = [];
    app.addHook(
      "onRequest",
      forgeRemoteAuthHook({
        onAuthOutcome(outcome) {
          outcomes.push(outcome);
          throw new Error("logger failed");
        },
      }),
    );
    let outcomeCountAtSend: number | undefined;
    app.addHook("onSend", async () => {
      outcomeCountAtSend = outcomes.length;
    });
    app.get("/protected", () => expect.unreachable("Handler ran on rejection"));

    const response = await app.inject({
      url: "/protected",
      headers: { authorization: "Bearer invalid" },
    });

    expect(response.statusCode).toBe(401);
    expect(response.json()).toStrictEqual({
      type: "https://httpstatuses.io/401",
      status: 401,
      title: "Unauthorized",
      detail: "Forge Remote authentication failed",
    });
    expect(outcomeCountAtSend).toBe(1);
    expect(outcomes).toStrictEqual([
      {
        event: "remote.auth.rejected",
        reason: "authentication-rejected",
        status: 401,
      },
    ]);
    await app.close();
  });

  it("rejects an invalid or expired FIT", async () => {
    const { keyPair, token } = await createSignedToken();
    const expired = await signTestJwt(
      keyPair,
      { sub: "user-1", app: { id: audience } },
      { audience, issuer: "forge/invocation-token", expiresIn: "-1h" },
    );
    const app = fastify();
    app.addHook(
      "onRequest",
      forgeRemoteAuthHook({ audience, jwks: keyPair.jwks }),
    );
    app.get("/protected", () => ({ ok: true }));

    const [invalidResponse, expiredResponse] = await Promise.all([
      app.inject({
        method: "GET",
        url: "/protected",
        headers: { authorization: `Bearer ${tamperSignature(token)}` },
      }),
      app.inject({
        method: "GET",
        url: "/protected",
        headers: { authorization: `Bearer ${expired}` },
      }),
    ]);

    expect(invalidResponse.statusCode).toBe(401);
    expect(expiredResponse.statusCode).toBe(401);
    await app.close();
  });

  it("reports only verification unavailability without waiting for the observer to settle", async () => {
    const { token } = await createSignedToken();
    const app = fastify();
    const outcomes: unknown[] = [];
    let rejectObserver!: (reason: Error) => void;
    const pending = new Promise<void>((_, reject) => {
      rejectObserver = reject;
    });
    app.addHook(
      "onRequest",
      forgeRemoteAuthHook({
        audience,
        jwksUrl: "https://fastify-jwks-failure.example.test/jwks.json",
        onAuthOutcome(outcome) {
          outcomes.push(outcome);
          return pending;
        },
      }),
    );
    app.get("/protected", () => expect.unreachable("Handler ran on rejection"));

    vi.stubGlobal("fetch", async () => {
      throw new Error("private network exception");
    });
    try {
      const response = await app.inject({
        url: "/protected",
        headers: { authorization: `Bearer ${token}` },
      });

      expect(response.statusCode).toBe(502);
      expect(response.json()).toStrictEqual({
        type: "https://httpstatuses.io/502",
        status: 502,
        title: "Bad Gateway",
        detail: "Forge Invocation Token verification could not complete",
        timestamp: expect.any(String),
      });
      expect(outcomes).toStrictEqual([
        {
          event: "remote.auth.rejected",
          reason: "verification-unavailable",
          status: 502,
        },
      ]);
      rejectObserver(new Error("logger failed"));
      // Give Node a turn to report any unhandled rejection to Vitest.
      await new Promise<void>((resolve) => setImmediate(resolve));
    } finally {
      vi.unstubAllGlobals();
      await app.close();
    }
  });

  it("preserves the core 500 response without emitting an outcome", async () => {
    const { token } = await createSignedToken();
    const app = fastify();
    const onAuthOutcome = vi.fn();
    app.addHook(
      "onRequest",
      forgeRemoteAuthHook({
        audience,
        jwks: async () => {
          throw new Error("JWKS unavailable");
        },
        onAuthOutcome,
      }),
    );
    app.get("/protected", () => ({ ok: true }));

    const response = await app.inject({
      method: "GET",
      url: "/protected",
      headers: { authorization: `Bearer ${token}` },
    });

    expect(response.statusCode).toBe(500);
    expect(response.json()).toMatchObject({ status: 500 });
    expect(onAuthOutcome).not.toHaveBeenCalled();
    await app.close();
  });

  it("uses configured forwarded-token headers", async () => {
    const { keyPair, token } = await createSignedToken();
    const app = fastify();
    app.addHook(
      "onRequest",
      forgeRemoteAuthHook({
        audience,
        jwks: keyPair.jwks,
        systemTokenHeader: "x-system",
        userTokenHeader: "x-user",
      }),
    );
    app.get("/protected", (request) => {
      const tokens = request.forgeRemoteContext?.forwardedTokens;
      return {
        systemMatches: tokens?.system?.token === "system-token",
        userMatches: tokens?.user?.token === "user-token",
      };
    });

    const response = await app.inject({
      method: "GET",
      url: "/protected",
      headers: {
        authorization: `Bearer ${token}`,
        "x-system": "system-token",
        "x-user": "user-token",
      },
    });

    expect(response.json()).toEqual({ systemMatches: true, userMatches: true });
    await app.close();
  });

  it("uses the first value of array header values", async () => {
    const { keyPair, token } = await createSignedToken();
    const request = {
      headers: {
        authorization: [`Bearer ${token}`, "Bearer ignored"],
        "x-forge-oauth-system": ["system-token", "ignored"],
      },
    };
    const reply = { code: () => reply, send: async () => undefined };

    await forgeRemoteAuthHook({ audience, jwks: keyPair.jwks }).call(
      {} as never,
      request as never,
      reply as never,
    );

    expect(
      (request as { forgeRemoteContext?: ForgeRemoteContext })
        .forgeRemoteContext?.forwardedTokens?.system?.token,
    ).toBe("system-token");
  });
});
