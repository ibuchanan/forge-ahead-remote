import { expect, it, vi } from "vitest";

vi.mock("jose", () => {
  throw new Error("health must not import jose");
});
vi.mock("zod", () => {
  throw new Error("health must not import zod");
});
vi.mock("express", () => {
  throw new Error("health must not import express");
});
vi.mock("fastify", () => {
  throw new Error("health must not import fastify");
});
vi.mock("@forge-ahead/logging", () => {
  throw new Error("health must not import logging");
});
vi.mock("../src/logging", () => {
  throw new Error("health must not import the logging subpath");
});
vi.mock("@forge/kvs", () => {
  throw new Error("health must not import storage");
});
vi.mock("@forge/api", () => {
  throw new Error("health must not import the Forge runtime");
});

it("runs the health subpath without auth, framework, logging, or storage dependencies", async () => {
  const { createHealthMonitor, runHealthMonitor } = await import(
    "../src/health"
  );
  const monitor = createHealthMonitor({
    appVersion: "1",
    environment: "test",
    checks: [],
  });
  expect(await runHealthMonitor(monitor, { mode: "live" })).toMatchObject({
    overallStatus: "pass",
    checks: {},
  });
});
