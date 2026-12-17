import fastify from "fastify";
import { describe, expect, it } from "vitest";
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

  it("maps an unexpected verifier error to the core 500 response", async () => {
    const { token } = await createSignedToken();
    const app = fastify();
    app.addHook(
      "onRequest",
      forgeRemoteAuthHook({
        audience,
        jwks: async () => {
          throw new Error("JWKS unavailable");
        },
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
