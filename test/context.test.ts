import { inspect } from "node:util";
import { describe, expect, it } from "vitest";
import { buildForgeRemoteContext, getForgeApiBaseUrl } from "../src/context";

it("returns the tenant API base URL unchanged when both FIT claims exist", () => {
  expect(
    getForgeApiBaseUrl({
      app: {
        tenantApiBaseUrl: "https://TENANT.example.test:443/gateway/%7e",
        apiBaseUrl: "https://legacy.example.test/ex/jira/cloud-id",
      },
    }),
  ).toBe("https://TENANT.example.test:443/gateway/%7e");
});

it("falls back to the legacy API base URL on an invocation without the tenant claim", () => {
  expect(
    getForgeApiBaseUrl({
      app: { apiBaseUrl: "https://legacy.example.test/ex/jira/cloud-id" },
    }),
  ).toBe("https://legacy.example.test/ex/jira/cloud-id");
});

it("does not construct or reuse a URL when neither claim exists", () => {
  const fit = {
    app: { tenantApiBaseUrl: "https://tenant.example.test/gateway" },
  };
  expect(getForgeApiBaseUrl(fit)).toBe("https://tenant.example.test/gateway");
  expect(
    getForgeApiBaseUrl({
      app: { id: "ari:cloud:ecosystem::app/123" },
      context: { cloudId: "cloud-id" },
    }),
  ).toBeUndefined();
  expect(getForgeApiBaseUrl({})).toBeUndefined();
});

describe("buildForgeRemoteContext", () => {
  it("builds a context from a verified FIT payload and verification metadata", () => {
    const fit = { app: { id: "ari:cloud:ecosystem::app/123" } };
    const verification = { audience: "ari:cloud:ecosystem::app/123" };

    const context = buildForgeRemoteContext({
      fit,
      verification,
    });

    expect(context.fit).toBe(fit);
    expect(context.verification).toBe(verification);
    expect(context.verification).toEqual({
      audience: "ari:cloud:ecosystem::app/123",
    });
    expect(context.forwardedTokens).toBeUndefined();
  });

  it("wraps forwarded system and user token strings with their kind", () => {
    const context = buildForgeRemoteContext({
      fit: {},
      verification: { audience: "aud" },
      forwardedSystemToken: "system-token-value",
      forwardedUserToken: "user-token-value",
    });

    const tokens = context.forwardedTokens;
    expect(tokens?.system?.kind).toBe("system");
    expect(tokens?.system?.token).toBe("system-token-value");
    expect(tokens?.user?.kind).toBe("user");
    expect(tokens?.user?.token).toBe("user-token-value");
  });

  it("redacts forwarded tokens when the context is serialized to JSON", () => {
    const systemToken = "sentinel-system-oauth-token";
    const userToken = "sentinel-user-oauth-token";
    const context = buildForgeRemoteContext({
      fit: {},
      verification: { audience: "aud" },
      forwardedSystemToken: systemToken,
      forwardedUserToken: userToken,
    });

    const serialized = JSON.stringify(context);
    expect(serialized).not.toContain(systemToken);
    expect(serialized).not.toContain(userToken);
    expect(JSON.parse(serialized).forwardedTokens).toEqual({
      system: { kind: "system", token: "[REDACTED]" },
      user: { kind: "user", token: "[REDACTED]" },
    });
    expect(context.forwardedTokens?.system?.token).toBe(systemToken);
    expect(context.forwardedTokens?.user?.token).toBe(userToken);
  });

  it("shows redacted forwarded tokens in Node inspection", () => {
    const systemToken = "sentinel-system-oauth-token";
    const userToken = "sentinel-user-oauth-token";
    const context = buildForgeRemoteContext({
      fit: {},
      verification: { audience: "aud" },
      forwardedSystemToken: systemToken,
      forwardedUserToken: userToken,
    });

    const output = inspect(context, { depth: null, getters: true });
    expect(output).not.toContain(systemToken);
    expect(output).not.toContain(userToken);
    expect(output.match(/\[REDACTED\]/g) ?? []).toHaveLength(2);
  });

  it("wraps a forwarded system token without requiring a user token", () => {
    const context = buildForgeRemoteContext({
      fit: {},
      verification: { audience: "aud" },
      forwardedSystemToken: "system-token-value",
    });

    expect(context.forwardedTokens?.system?.token).toBe("system-token-value");
    expect(context.forwardedTokens?.user).toBeUndefined();
  });

  it("wraps a forwarded user token without requiring a system token", () => {
    const context = buildForgeRemoteContext({
      fit: {},
      verification: { audience: "aud" },
      forwardedUserToken: "user-token-value",
    });

    expect(context.forwardedTokens?.user?.token).toBe("user-token-value");
    expect(context.forwardedTokens?.system).toBeUndefined();
  });

  it("keeps a forwarded token opaque even when it is not a well-formed JWT", () => {
    const context = buildForgeRemoteContext({
      fit: {},
      verification: { audience: "aud" },
      forwardedUserToken: "not-a-jwt-at-all",
    });

    expect(context.forwardedTokens?.user?.token).toBe("not-a-jwt-at-all");
  });

  it("preserves empty forwarded token strings as opaque values", () => {
    const context = buildForgeRemoteContext({
      fit: {},
      verification: { audience: "aud" },
      forwardedSystemToken: "",
      forwardedUserToken: "",
    });

    expect(context.forwardedTokens?.system?.token).toBe("");
    expect(context.forwardedTokens?.user?.token).toBe("");
  });

  it("preserves issuer metadata when supplied", () => {
    const verification = {
      audience: "aud",
      issuer: "forge/invocation-token",
    };

    const context = buildForgeRemoteContext({
      fit: {},
      verification,
    });

    expect(context.verification).toBe(verification);
    expect(context.verification).toEqual({
      audience: "aud",
      issuer: "forge/invocation-token",
    });
  });
});
