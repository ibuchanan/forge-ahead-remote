import { afterEach, expect, it, vi } from "vitest";
import { validateAuthHeader, validateForgeRemoteRequest } from "../src/index";
import {
  generateTestKeyPair,
  signTestJwt,
  TEST_APP_ID,
} from "./jwt-test-helpers";

afterEach(() => vi.unstubAllGlobals());

const options = {
  audience: TEST_APP_ID,
  isolatedCloud: {
    jwksUrlTemplate: "https://jwks.{IC_LABEL}.example.test/keys",
    allowedLabels: ["north_1-a"],
  },
};

it("verifies an allowed Isolated Cloud FIT using its configured key set", async () => {
  const key = await generateTestKeyPair("isolated-north");
  const token = await signTestJwt(
    key,
    { app: { id: TEST_APP_ID }, icLabel: "north_1-a" },
    { audience: TEST_APP_ID },
  );
  const fetchJwks = vi.fn(async (_url: string) =>
    Response.json({ keys: [key.publicJwk] }),
  );
  vi.stubGlobal("fetch", fetchJwks);

  const result = await validateAuthHeader({
    ...options,
    authorization: `Bearer ${token}`,
  });

  expect(fetchJwks.mock.calls.map(([url]) => String(url))).toEqual([
    "https://jwks.north_1-a.example.test/keys",
  ]);
  expect(result.isOk()).toBe(true);
  const request = await validateForgeRemoteRequest({
    ...options,
    headers: { authorization: `Bearer ${token}` },
  });
  expect(request.isOk()).toBe(true);
  expect(fetchJwks).toHaveBeenCalledTimes(1);
});

it.each(["unlisted", "with/slash", "", "x".repeat(51), null, 3])(
  "rejects an invalid or unknown label (%s) without fetching keys",
  async (icLabel) => {
    const key = await generateTestKeyPair("rejected-label");
    const token = await signTestJwt(
      key,
      { app: { id: TEST_APP_ID }, icLabel },
      { audience: TEST_APP_ID },
    );
    const fetchJwks = vi.fn();
    vi.stubGlobal("fetch", fetchJwks);

    const result = await validateAuthHeader({
      ...options,
      authorization: `Bearer ${token}`,
    });

    expect(result.isErr() && result.error.kind).toBe(
      "isolated-cloud-label-not-allowed",
    );
    expect(result.isErr() && result.error.response.status).toBe(401);
    expect(fetchJwks).not.toHaveBeenCalled();
  },
);

it("uses the Commercial default when a FIT has no Isolated Cloud label", async () => {
  const key = await generateTestKeyPair("commercial");
  const token = await signTestJwt(
    key,
    { app: { id: TEST_APP_ID } },
    { audience: TEST_APP_ID },
  );
  const fetchJwks = vi.fn(async (_url: string) =>
    Response.json({ keys: [key.publicJwk] }),
  );
  vi.stubGlobal("fetch", fetchJwks);

  const result = await validateAuthHeader({
    ...options,
    authorization: `Bearer ${token}`,
  });

  expect(result.isOk()).toBe(true);
  expect(fetchJwks.mock.calls.map(([url]) => String(url))).toEqual([
    "https://forge.cdn.prod.atlassian-dev.net/.well-known/jwks.json",
  ]);
});

it("rejects an invalid Isolated Cloud JWKS template at configuration time", async () => {
  const fetchJwks = vi.fn();
  vi.stubGlobal("fetch", fetchJwks);

  await expect(
    validateAuthHeader({
      ...options,
      isolatedCloud: {
        ...options.isolatedCloud,
        jwksUrlTemplate: "https://jwks.example.test/keys",
      },
    }),
  ).rejects.toThrow(/\{IC_LABEL\}/);
  expect(fetchJwks).not.toHaveBeenCalled();
});
