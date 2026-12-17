import { once } from "node:events";
import express from "express";
import fastify from "fastify";
import { expect, it } from "vitest";
import { forgeRemoteAuthMiddleware } from "../src/express";
import { forgeRemoteAuthHook } from "../src/fastify";
import { validateAuthHeader, validateForgeRemoteRequest } from "../src/index";
import { generateTestKeyPair, signTestJwt } from "./jwt-test-helpers";

it.each([forgeRemoteAuthMiddleware, forgeRemoteAuthHook])(
  "rejects malformed configuration at adapter setup (%s)",
  (setup) => {
    expect(() => setup({ jwksUrl: "http://localhost/jwks" })).toThrow(/HTTPS/);
    expect(() => setup({ audience: "not-an-app-id" })).toThrow(/app ID/);
  },
);

it("shares one JWKS fetch per location across validators and adapters", async () => {
  const audience =
    "ari:cloud:ecosystem::app/70e84df8-f694-4d54-9621-7862fe3af739";
  const keyPair = await generateTestKeyPair("cache-test-key");
  const token = await signTestJwt(
    keyPair,
    { app: { id: audience } },
    { audience, issuer: "forge/invocation-token" },
  );
  const headers = { authorization: `Bearer ${token}` };
  const app = express();
  const fastifyApp = fastify();
  const fetches: string[] = [];
  app.get(["/jwks", "/other-jwks"], (request, response) => {
    fetches.push(request.path);
    response.json({ keys: [keyPair.publicJwk] });
  });

  const server = app.listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") {
      throw new Error("Expected a loopback TCP address");
    }
    const origin = `http://127.0.0.1:${address.port}`;
    const jwksUrl = `${origin}/jwks`;
    const options = { audience, jwksUrl, allowInsecureJwksUrl: true };
    app.get(
      "/protected",
      forgeRemoteAuthMiddleware(options),
      (_request, response) => {
        response.sendStatus(204);
      },
    );
    fastifyApp.addHook("onRequest", forgeRemoteAuthHook(options));
    fastifyApp.get("/protected", (_request, reply) => reply.code(204).send());

    const auth = await validateAuthHeader({ ...options, ...headers });
    expect(auth.isOk()).toBe(true);
    const request = await validateForgeRemoteRequest({
      ...options,
      headers,
      jwksUrl: new URL(jwksUrl),
    });
    expect(request.isOk()).toBe(true);
    const expressResponse = await fetch(`${origin}/protected`, { headers });
    expect(expressResponse.status).toBe(204);
    const fastifyResponse = await fastifyApp.inject({
      url: "/protected",
      headers,
    });
    expect(fastifyResponse.statusCode).toBe(204);
    expect(fetches).toEqual(["/jwks"]);
    await expect(
      validateAuthHeader({ audience, ...headers, jwksUrl }),
    ).rejects.toThrow(/HTTPS/);
    expect(fetches).toEqual(["/jwks"]);

    const otherUrl = `${origin}/other-jwks`;
    const injected = await validateAuthHeader({
      audience,
      ...headers,
      jwksUrl: otherUrl,
      jwks: keyPair.jwks,
    });
    expect(injected.isOk()).toBe(true);
    expect(fetches).toEqual(["/jwks"]);

    const other = await validateAuthHeader({
      ...options,
      ...headers,
      jwksUrl: otherUrl,
    });
    expect(other.isOk()).toBe(true);
    expect(fetches).toEqual(["/jwks", "/other-jwks"]);
  } finally {
    await Promise.all([fastifyApp.close(), server[Symbol.asyncDispose]()]);
  }
});
