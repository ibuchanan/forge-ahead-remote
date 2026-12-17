import { describe, expect, it, vi } from "vitest";
import { buildForgeRemoteContext } from "../src/context";
import {
  createHealthRouter,
  type ForgeRemoteRequest,
  forgeRemoteAuthMiddleware,
  forgeRemoteServerCallContextBuilder,
  forgeRemoteUserBuilder,
  getForgeRemoteContext,
} from "../src/express";
import { createHealthMonitor } from "../src/health";
import type { ForgeRemoteAuthOutcome } from "../src/index";
import {
  generateTestKeyPair,
  signTestJwt,
  tamperSignature,
} from "./jwt-test-helpers";

const audience =
  "ari:cloud:ecosystem::app/70e84df8-f694-4d54-9621-7862fe3af739";
const principal = "655362:312d3308-8954-42b0-aa38-771a10c88656";

function makeRequest(
  overrides: Partial<ForgeRemoteRequest> = {},
): ForgeRemoteRequest {
  return {
    headers: {},
    ...overrides,
  } as ForgeRemoteRequest;
}

interface MockResponse {
  statusCode: number;
  headers: Record<string, string | number | string[]>;
  body: unknown;
  status(code: number): MockResponse;
  setHeader(name: string, value: string | number | string[]): MockResponse;
  json(value: unknown): MockResponse;
  send(value: unknown): MockResponse;
}

function makeResponse(): MockResponse {
  const res: MockResponse = {
    statusCode: 200,
    headers: {},
    body: undefined,
    status(code: number) {
      res.statusCode = code;
      return res;
    },
    setHeader(name: string, value: string | number | string[]) {
      res.headers[name] = value;
      return res;
    },
    json(value: unknown) {
      res.body = value;
      return res;
    },
    send(value: unknown) {
      res.body = value;
      return res;
    },
  };
  return res;
}

function probeHealth(
  router: ReturnType<typeof createHealthRouter>,
  url: string,
) {
  const res = makeResponse();
  return new Promise<{ status: number; body: unknown }>((resolve, reject) => {
    res.json = (body) => {
      resolve({ status: res.statusCode, body });
      return res;
    };
    router(
      makeRequest({ method: "GET", url }),
      res as never,
      (error?: unknown) => {
        reject(error ?? new Error(`No health route for ${url}`));
      },
    );
  });
}

describe("createHealthRouter", () => {
  it.each([
    ["/livez", "process", "live", "warn", 200],
    ["/readyz", "database", "ready", "fail", 503],
  ] as const)(
    "serves %s without authentication",
    async (path, name, mode, overallStatus, status) => {
      const component = { name, status: overallStatus, latencyMs: 1 };
      const otherCheck = vi.fn(async () => ({
        name: "other",
        status: "pass" as const,
        latencyMs: 0,
      }));
      const monitor = createHealthMonitor({
        appVersion: "1.2.3",
        environment: "test",
        now: () => 0,
        checks: [
          { name, mode: [mode], check: async () => component },
          {
            name: "other",
            mode: [mode === "live" ? "ready" : "live"],
            check: otherCheck,
          },
        ],
      });

      expect(await probeHealth(createHealthRouter(monitor), path)).toEqual({
        status,
        body: {
          appVersion: "1.2.3",
          environment: "test",
          timestamp: "1970-01-01T00:00:00.000Z",
          overallStatus,
          checks: { [name]: component },
        },
      });
      expect(otherCheck).not.toHaveBeenCalled();
    },
  );

  it("reuses cached readiness reports until the monitor's TTL expires", async () => {
    let now = 0;
    const check = vi.fn(async () => ({
      name: "database",
      status: "pass" as const,
      latencyMs: 0,
    }));
    const router = createHealthRouter(
      createHealthMonitor({
        appVersion: "1.2.3",
        environment: "test",
        now: () => now,
        readinessTtlMs: 10,
        checks: [{ name: "database", mode: ["ready"], check }],
      }),
    );

    const first = await probeHealth(router, "/readyz");
    now = 9;
    expect(await probeHealth(router, "/readyz")).toEqual(first);
    expect(check).toHaveBeenCalledOnce();

    now = 10;
    expect((await probeHealth(router, "/readyz")).body).toMatchObject({
      timestamp: "1970-01-01T00:00:00.010Z",
    });
    expect(check).toHaveBeenCalledTimes(2);
  });
});

function makeNext() {
  let called = false;
  const next = () => {
    called = true;
  };
  return { next, wasCalled: () => called };
}

describe("forgeRemoteAuthMiddleware", () => {
  it("attaches a ForgeRemoteContext when the FIT is valid", async () => {
    const keyPair = await generateTestKeyPair("test-kid");
    const token = await signTestJwt(
      keyPair,
      { principal, app: { id: audience } },
      { audience, issuer: "forge/invocation-token" },
    );
    const req = makeRequest({
      headers: {
        authorization: `Bearer ${token}`,
        "x-forge-oauth-system": "system-token",
        "x-forge-oauth-user": "user-token",
      },
    });
    const res = makeResponse();
    const { next, wasCalled } = makeNext();
    const middleware = forgeRemoteAuthMiddleware({
      audience,
      jwks: keyPair.jwks,
    });

    await middleware(req, res as never, next);

    expect(wasCalled()).toBe(true);
    expect(req.forgeRemoteContext).toBeTruthy();
    expect(req.forgeRemoteContext?.fit.principal).toBe(principal);
    const tokens = req.forgeRemoteContext?.forwardedTokens;
    expect(tokens?.system?.token).toBe("system-token");
    expect(tokens?.user?.token).toBe("user-token");
  });

  it("observes acceptance after attaching context and before calling next", async () => {
    const keyPair = await generateTestKeyPair("test-kid");
    const token = await signTestJwt(
      keyPair,
      { principal, app: { id: audience } },
      { audience },
    );
    const req = makeRequest({
      headers: {
        authorization: `Bearer ${token}`,
        "x-forge-oauth-system": "system-token",
        "x-forge-oauth-user": "user-token",
      },
      body: { sensitive: "request-body" },
    });
    const res = makeResponse();
    const calls: unknown[] = [];
    const middleware = forgeRemoteAuthMiddleware({
      audience,
      jwks: keyPair.jwks,
      onAuthOutcome(outcome) {
        calls.push([outcome, req.forgeRemoteContext?.fit.principal]);
      },
    });

    await middleware(req, res as never, () => calls.push("next"));

    expect(calls).toStrictEqual([
      [{ event: "remote.auth.accepted" }, principal],
      "next",
    ]);
    expect(res.body).toBeUndefined();
  });

  it("observes authentication rejection before sending the unchanged 401 response", async () => {
    const req = makeRequest({ headers: { authorization: "Bearer invalid" } });
    const res = makeResponse();
    const { next, wasCalled } = makeNext();
    const calls: unknown[] = [];
    const middleware = forgeRemoteAuthMiddleware({
      audience,
      onAuthOutcome(outcome) {
        calls.push([outcome, res.body]);
      },
    });

    await middleware(req, res as never, next);

    expect(calls).toStrictEqual([
      [
        {
          event: "remote.auth.rejected",
          reason: "authentication-rejected",
          status: 401,
        },
        undefined,
      ],
    ]);
    expect(wasCalled()).toBe(false);
    expect(res.statusCode).toBe(401);
    expect(res.body).toStrictEqual({
      type: "https://httpstatuses.io/401",
      title: "Unauthorized",
      status: 401,
      detail: "Forge Remote authentication failed",
    });
  });

  it("observes verification unavailability without exposing the JWKS error", async () => {
    const keyPair = await generateTestKeyPair("test-kid");
    const token = await signTestJwt(keyPair, { principal }, { audience });
    const req = makeRequest({ headers: { authorization: `Bearer ${token}` } });
    const res = makeResponse();
    const { next, wasCalled } = makeNext();
    const onAuthOutcome = vi.fn<(outcome: ForgeRemoteAuthOutcome) => void>();

    vi.stubGlobal("fetch", async () => {
      throw new Error("private network exception");
    });
    try {
      const middleware = forgeRemoteAuthMiddleware({
        audience,
        jwksUrl: "https://express-jwks-failure.example.test/jwks.json",
        onAuthOutcome,
      });
      await middleware(req, res as never, next);
    } finally {
      vi.unstubAllGlobals();
    }

    expect(onAuthOutcome.mock.calls).toStrictEqual([
      [
        {
          event: "remote.auth.rejected",
          reason: "verification-unavailable",
          status: 502,
        },
      ],
    ]);
    expect(wasCalled()).toBe(false);
    expect(res.statusCode).toBe(502);
    expect(res.body).toStrictEqual({
      type: "https://httpstatuses.io/502",
      title: "Bad Gateway",
      status: 502,
      detail: "Forge Invocation Token verification could not complete",
      instance: undefined,
      timestamp: expect.any(String),
    });
  });

  it("still sends the rejection response when the observer throws", async () => {
    const req = makeRequest();
    const res = makeResponse();
    const { next, wasCalled } = makeNext();
    const onAuthOutcome = vi.fn(() => {
      throw new Error("observer failed");
    });
    const middleware = forgeRemoteAuthMiddleware({ audience, onAuthOutcome });

    await middleware(req, res as never, next);

    expect(onAuthOutcome).toHaveBeenCalledTimes(1);
    expect(wasCalled()).toBe(false);
    expect(res.statusCode).toBe(401);
  });

  it("sends the response while the observer is pending and handles its later rejection", async () => {
    const req = makeRequest();
    const res = makeResponse();
    const { next, wasCalled } = makeNext();
    let rejectObserver!: (reason: Error) => void;
    const pending = new Promise<void>((_, reject) => {
      rejectObserver = reject;
    });
    const onAuthOutcome = vi.fn(() => pending);
    const middleware = forgeRemoteAuthMiddleware({ audience, onAuthOutcome });

    await middleware(req, res as never, next);

    expect(onAuthOutcome).toHaveBeenCalledTimes(1);
    expect(wasCalled()).toBe(false);
    expect(res.statusCode).toBe(401);
    expect(res.body).toBeDefined();
    rejectObserver(new Error("observer failed"));
    // Let Node report any unhandled rejection to Vitest.
    await new Promise<void>((resolve) => setImmediate(resolve));
  });

  it("preserves unexpected verification failures without emitting an outcome", async () => {
    const keyPair = await generateTestKeyPair("test-kid");
    const token = await signTestJwt(
      keyPair,
      { app: { id: audience } },
      { audience },
    );
    const req = makeRequest({ headers: { authorization: `Bearer ${token}` } });
    const res = makeResponse();
    const { next, wasCalled } = makeNext();
    const onAuthOutcome = vi.fn<(outcome: ForgeRemoteAuthOutcome) => void>();
    const middleware = forgeRemoteAuthMiddleware({
      audience,
      jwks: keyPair.jwks,
      checkReplay: async () => {
        throw new Error("replay store failed");
      },
      onAuthOutcome,
    });

    await middleware(req, res as never, next);

    expect(onAuthOutcome).not.toHaveBeenCalled();
    expect(wasCalled()).toBe(false);
    expect(res.statusCode).toBe(500);
    expect(res.body).toMatchObject({
      status: 500,
      detail: "Forge Invocation Token verification failed unexpectedly",
    });
  });

  it("rejects a missing authorization header with 401", async () => {
    const req = makeRequest({ headers: {} });
    const res = makeResponse();
    const { next, wasCalled } = makeNext();
    const middleware = forgeRemoteAuthMiddleware({
      jwks: async () => {
        throw new Error("should not be called");
      },
    });

    await middleware(req, res as never, next);

    expect(wasCalled()).toBe(false);
    expect(res.statusCode).toBe(401);
    expect(res.body).toEqual(
      expect.objectContaining({
        status: 401,
        title: "Unauthorized",
        detail: "Forge Remote authentication failed",
      }),
    );
  });

  it("rejects a tampered FIT with 401", async () => {
    const keyPair = await generateTestKeyPair("test-kid");
    const token = await signTestJwt(
      keyPair,
      { sub: "user-1", app: { id: audience } },
      { audience },
    );
    const req = makeRequest({
      headers: { authorization: `Bearer ${tamperSignature(token)}` },
    });
    const res = makeResponse();
    const { next, wasCalled } = makeNext();
    const middleware = forgeRemoteAuthMiddleware({
      audience,
      jwks: keyPair.jwks,
    });

    await middleware(req, res as never, next);

    expect(wasCalled()).toBe(false);
    expect(res.statusCode).toBe(401);
  });

  it("rejects a request with a JWT signed by an untrusted key with 401", async () => {
    const trustedKeyPair = await generateTestKeyPair("test-kid");
    const signingKeyPair = await generateTestKeyPair("test-kid");
    const token = await signTestJwt(
      signingKeyPair,
      { sub: "user-1", app: { id: audience } },
      { audience },
    );
    const req = makeRequest({
      headers: { authorization: `Bearer ${token}` },
    });
    const res = makeResponse();
    const { next, wasCalled } = makeNext();
    const middleware = forgeRemoteAuthMiddleware({
      audience,
      jwks: trustedKeyPair.jwks,
    });

    await middleware(req, res as never, next);

    expect(wasCalled()).toBe(false);
    expect(res.statusCode).toBe(401);
  });
});

describe("forgeRemoteUserBuilder", () => {
  it("returns an authenticated user with the FIT principal as userName", async () => {
    const req = makeRequest({
      forgeRemoteContext: buildForgeRemoteContext({
        fit: { principal },
        verification: { audience },
      }),
    });

    const user = await forgeRemoteUserBuilder(req);

    expect(user.isAuthenticated).toBe(true);
    expect(user.userName).toBe(principal);
  });

  it("returns an unauthenticated user when no context is attached", async () => {
    const req = makeRequest();

    const user = await forgeRemoteUserBuilder(req);

    expect(user.isAuthenticated).toBe(false);
    expect(user.userName).toBe("");
  });
});

describe("getForgeRemoteContext", () => {
  it("returns undefined for unauthenticated SDK users and look-alikes", async () => {
    const unauthenticated = await forgeRemoteUserBuilder(makeRequest());
    const lookAlike = {
      isAuthenticated: true,
      userName: principal,
      forgeRemoteContext: buildForgeRemoteContext({
        fit: { principal },
        verification: { audience },
      }),
    };
    expect(getForgeRemoteContext(undefined)).toBeUndefined();
    expect(getForgeRemoteContext(unauthenticated)).toBeUndefined();
    expect(getForgeRemoteContext(lookAlike)).toBeUndefined();
  });

  it("omits missing callback fields without making them required for verification", async () => {
    const user = await forgeRemoteUserBuilder(
      makeRequest({
        forgeRemoteContext: buildForgeRemoteContext({
          fit: {},
          verification: { audience },
          forwardedSystemToken: "system-token",
        }),
      }),
    );
    expect(user.isAuthenticated).toBe(false);
    expect(getForgeRemoteContext(user)).toStrictEqual({});
  });

  it.each([
    { apiBaseUrl: "https://legacy.example.test" },
    { apiBaseURL: "https://legacy.example.test" },
  ])("exposes the legacy URL from %j under the same field", async (app) => {
    const user = await forgeRemoteUserBuilder(
      makeRequest({
        forgeRemoteContext: buildForgeRemoteContext({
          fit: { app },
          verification: { audience },
        }),
      }),
    );
    expect(getForgeRemoteContext(user)).toStrictEqual({
      apiBaseUrl: "https://legacy.example.test",
    });
  });

  it("returns only the Jira callback inputs from a verified request's A2A user", async () => {
    const keyPair = await generateTestKeyPair("callback-kid");
    const token = await signTestJwt(
      keyPair,
      {
        principal,
        context: { cloudId: "ari:cloud:jira::site/tenant-123" },
        app: {
          id: audience,
          tenantApiBaseUrl: "https://tenant.example.test/ex/jira/tenant-123",
          apiBaseUrl: "https://legacy.example.test/ex/jira/tenant-123",
          apiBaseURL:
            "https://legacy-uppercase.example.test/ex/jira/tenant-123",
        },
      },
      { audience },
    );
    const req = makeRequest({
      headers: {
        authorization: `Bearer ${token}`,
        "x-forge-oauth-system": "system-token",
        "x-forge-oauth-user": "user-token",
      },
    });
    const { next, wasCalled } = makeNext();
    await forgeRemoteAuthMiddleware({ audience, jwks: keyPair.jwks })(
      req,
      makeResponse() as never,
      next,
    );
    expect(wasCalled()).toBe(true);

    const callContext = forgeRemoteServerCallContextBuilder()({
      user: await forgeRemoteUserBuilder(req),
      headers: {},
      extensions: undefined,
    });
    const callback = getForgeRemoteContext(callContext.user);
    expect(callback).toStrictEqual({
      cloudId: "tenant-123",
      invokerId: principal,
      apiBaseUrl: "https://tenant.example.test/ex/jira/tenant-123",
      userToken: req.forgeRemoteContext?.forwardedTokens?.user,
    });
    expect(callback?.userToken).toBe(
      req.forgeRemoteContext?.forwardedTokens?.user,
    );
    expect(callback?.userToken?.token).toBe("user-token");
  });
});

describe("forgeRemoteServerCallContextBuilder", () => {
  it("is exported as a ServerCallContextBuilder", async () => {
    const { forgeRemoteServerCallContextBuilder } = await import(
      "../src/express"
    );
    expect(typeof forgeRemoteServerCallContextBuilder).toBe("function");
  });

  it.each([undefined, { accountId: "example-user" }, ""])(
    "preserves the FIT tenant without an authenticated A2A user for principal %j",
    async (principal) => {
      // Forge Remote essentials: Commercial Cloud Confluence context.
      const user = await forgeRemoteUserBuilder(
        makeRequest({
          forgeRemoteContext: buildForgeRemoteContext({
            fit: {
              ...(principal === undefined ? {} : { principal }),
              context: {
                cloudId: "d0d52620-3203-4cfa-8db5-f2587155f0dd",
                moduleKey: "forge-remote-app-boot",
                siteUrl: "https://example.atlassian.net",
              },
            },
            verification: { audience },
          }),
        }),
      );
      const context = forgeRemoteServerCallContextBuilder()({
        user,
        headers: {},
        extensions: undefined,
      });

      expect(context.tenant).toBe("d0d52620-3203-4cfa-8db5-f2587155f0dd");
      expect(user.isAuthenticated).toBe(false);
      expect(user.userName).toBe("");
    },
  );

  it("sets tenant from a legacy Jira site ARI in the FIT context", async () => {
    const { ServerCallContext } = await import("@a2a-js/sdk/server");
    const req = makeRequest({
      forgeRemoteContext: buildForgeRemoteContext({
        fit: {
          principal,
          context: {
            cloudId: "ari:cloud:jira::site/tenant-123",
          },
        },
        verification: { audience: "app-1" },
      }),
    });
    const user = await forgeRemoteUserBuilder(req);
    const builder = forgeRemoteServerCallContextBuilder();

    const context = builder({
      user,
      headers: {},
      extensions: undefined,
    });

    expect(context).toBeInstanceOf(ServerCallContext);
    expect(context.tenant).toBe("tenant-123");
  });

  it.each([
    ["missing context", undefined],
    ["context without a cloudId", {}],
    [
      "a Bitbucket workspace ID",
      { workspaceId: "{b7ea02c9-0871-4858-a2a6-a190d7de977c}" },
    ],
    ["a non-string cloudId", { cloudId: 123 }],
    ["a malformed bare cloudId", { cloudId: "not-a-uuid" }],
    [
      "a malformed Jira site ARI",
      { cloudId: "ari:cloud:jira::site/tenant-123/extra" },
    ],
    [
      "a non-Jira site ARI",
      { cloudId: "ari:cloud:confluence::site/tenant-123" },
    ],
  ])("leaves tenant unset for %s", async (_scenario, fitContext) => {
    const user = await forgeRemoteUserBuilder(
      makeRequest({
        forgeRemoteContext: buildForgeRemoteContext({
          fit: { context: fitContext },
          verification: { audience },
        }),
      }),
    );
    const context = forgeRemoteServerCallContextBuilder()({
      user,
      headers: {},
      extensions: undefined,
    });

    expect(context.tenant).toBeUndefined();
  });
});
