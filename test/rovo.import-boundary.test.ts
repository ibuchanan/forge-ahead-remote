import { describe, expect, it, vi } from "vitest";

vi.mock("jose", () => {
  throw new Error("the rovo subpath must not import jose");
});
vi.mock("@forge-ahead/errors", () => {
  throw new Error("the rovo subpath must not import @forge-ahead/errors");
});
vi.mock("../src/context", () => {
  throw new Error(
    "the rovo subpath must not import Forge Remote context types",
  );
});
vi.mock("../src/verify", () => {
  throw new Error("the rovo subpath must not import src/verify.ts");
});
vi.mock("../src/invocation", () => {
  throw new Error("the rovo subpath must not import the invocation subpath");
});
vi.mock("express", () => {
  throw new Error("the rovo subpath must not import a framework package");
});
vi.mock("fastify", () => {
  throw new Error("the rovo subpath must not import a framework package");
});
vi.mock("hono", () => {
  throw new Error("the rovo subpath must not import a framework package");
});
vi.mock("@forge/api", () => {
  throw new Error("the rovo subpath must not import a Forge package");
});
vi.mock("@forge-ahead/logging", () => {
  throw new Error("the rovo subpath must not import a logging package");
});

vi.mock("node:http", () => {
  throw new Error("the rovo subpath must not import the HTTP runtime");
});
vi.mock("node:https", () => {
  throw new Error("the rovo subpath must not import the HTTPS runtime");
});
vi.mock("@forge/kvs", () => {
  throw new Error("the rovo subpath must not import Forge storage");
});
vi.mock("@a2a-js/sdk/server", () => {
  throw new Error("the rovo subpath must not import the SDK server runtime");
});
vi.mock("@a2a-js/sdk/server/express", () => {
  throw new Error("the rovo subpath must not import the SDK Express runtime");
});

describe("@forge-ahead/remote/rovo import boundary", () => {
  it("exposes the polling projector without HTTP, storage, or SDK server modules", async () => {
    const { projectRovoTaskStatusUpdates } = await import("../src/rovo");
    expect(
      projectRovoTaskStatusUpdates([], { returnImmediately: true }),
    ).toEqual([]);
  });
});
