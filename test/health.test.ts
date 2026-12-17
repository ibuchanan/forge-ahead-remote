import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type ComponentHealth,
  createHealthMonitor,
  defineHealthCheck,
  type HealthCheckContext,
  runHealthMonitor,
  toHealthHttpResponse,
} from "../src/health.js";

afterEach(() => vi.useRealTimers());

describe("toHealthHttpResponse", () => {
  it.each([
    ["pass", 200],
    ["warn", 200],
    ["fail", 503],
  ] as const)(
    "maps %s to HTTP %i with the full report",
    (overallStatus, status) => {
      const report = {
        appVersion: "1.2.3",
        environment: "production",
        timestamp: "2026-12-17T00:00:00.000Z",
        overallStatus,
        checks: {
          database: { name: "database", status: overallStatus, latencyMs: 5 },
        },
      };

      expect(toHealthHttpResponse(report)).toEqual({ status, body: report });
    },
  );
});

describe("runHealthMonitor", () => {
  it("reuses a readiness report until its TTL expires", async () => {
    let time = 0;
    const check = vi.fn(async () => {
      time += 5;
      return { name: "database", status: "pass", latencyMs: 5 } as const;
    });
    const monitor = createHealthMonitor({
      appVersion: "1.2.3",
      environment: "production",
      readinessTtlMs: 20,
      now: () => time,
      checks: [defineHealthCheck({ name: "database", mode: ["ready"], check })],
    });
    const first = await runHealthMonitor(monitor, { mode: "ready" });
    time = 24;
    expect(await runHealthMonitor(monitor, { mode: "ready" })).toBe(first);
    expect(check).toHaveBeenCalledOnce();

    time = 25;
    const refreshed = await runHealthMonitor(monitor, { mode: "ready" });
    expect(refreshed).not.toBe(first);
    expect(refreshed.timestamp).toBe("1970-01-01T00:00:00.025Z");
    expect(await runHealthMonitor(monitor, { mode: "ready" })).toBe(refreshed);
    expect(check).toHaveBeenCalledTimes(2);
  });
  it("forces a fresh readiness run and replaces the cached report", async () => {
    const result = { name: "database", status: "pass", latencyMs: 0 } as const;
    vi.useFakeTimers();
    const check = vi
      .fn(async () => result)
      .mockResolvedValueOnce(result)
      .mockImplementationOnce(async () => {
        await new Promise((resolve) => setTimeout(resolve, 5));
        return result;
      });
    const monitor = createHealthMonitor({
      appVersion: "1.2.3",
      environment: "production",
      readinessTtlMs: 20,
      now: () => 0,
      checks: [defineHealthCheck({ name: "database", mode: ["ready"], check })],
    });
    const first = await runHealthMonitor(monitor, { mode: "ready" });
    const refresh = runHealthMonitor(monitor, { mode: "ready", force: true });
    const cached = runHealthMonitor(monitor, { mode: "ready" });
    await vi.advanceTimersByTimeAsync(5);

    expect(await cached).toBe(first);
    const forced = await refresh;
    expect(forced).not.toBe(first);
    expect(await runHealthMonitor(monitor, { mode: "ready" })).toBe(forced);
    expect(check).toHaveBeenCalledTimes(2);
  });

  it("shares one refresh between overlapping readiness probes", async () => {
    vi.useFakeTimers();
    const check = vi.fn(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      return { name: "database", status: "pass", latencyMs: 5 } as const;
    });
    const monitor = createHealthMonitor({
      appVersion: "1.2.3",
      environment: "production",
      readinessTtlMs: 20,
      checks: [defineHealthCheck({ name: "database", mode: ["ready"], check })],
    });
    const initial = runHealthMonitor(monitor, { mode: "ready" });
    await vi.advanceTimersByTimeAsync(25);
    const first = await initial;

    const pending = runHealthMonitor(monitor, { mode: "ready" });
    const overlapping = runHealthMonitor(monitor, {
      mode: "ready",
      force: true,
    });
    await vi.advanceTimersByTimeAsync(5);
    const refreshed = await pending;
    expect(refreshed).not.toBe(first);
    expect(await overlapping).toBe(refreshed);
    expect(check).toHaveBeenCalledTimes(2);
  });

  it.each([undefined, 0, 20])(
    "never caches liveness, with readiness TTL %s",
    async (readinessTtlMs) => {
      const check = vi.fn(
        async () =>
          ({ name: "process", status: "pass", latencyMs: 0 }) as const,
      );
      const monitor = createHealthMonitor({
        appVersion: "1.2.3",
        environment: "production",
        ...(readinessTtlMs === undefined ? {} : { readinessTtlMs }),
        now: () => 0,
        checks: [
          defineHealthCheck({
            name: "process",
            mode: ["live", "ready"],
            check,
          }),
        ],
      });
      const ready = await runHealthMonitor(monitor, { mode: "ready" });
      const firstLive = await runHealthMonitor(monitor, { mode: "live" });
      const secondLive = await runHealthMonitor(monitor, { mode: "live" });
      expect(firstLive).not.toBe(ready);
      expect(secondLive).not.toBe(firstLive);
      expect(check).toHaveBeenCalledTimes(3);

      const nextReady = await runHealthMonitor(monitor, { mode: "ready" });
      if (readinessTtlMs) {
        expect(nextReady).toBe(ready);
        expect(check).toHaveBeenCalledTimes(3);
      } else {
        expect(nextReady).not.toBe(ready);
        expect(check).toHaveBeenCalledTimes(4);
      }
    },
  );

  it("reports thrown and rejected checks without exposing their error messages", async () => {
    vi.useFakeTimers();
    const healthy = { name: "healthy", status: "pass", latencyMs: 0 } as const;
    const monitor = createHealthMonitor({
      appVersion: "1.2.3",
      environment: "production",
      checks: [
        defineHealthCheck({
          name: "thrown",
          mode: ["ready"],
          check() {
            throw new Error("private-token");
          },
        }),
        defineHealthCheck({
          name: "rejected",
          mode: ["ready"],
          async check() {
            throw new Error("person@example.com");
          },
        }),
        defineHealthCheck({
          name: "healthy",
          mode: ["ready"],
          async check() {
            return { ...healthy, headers: { authorization: "private-token" } };
          },
        }),
      ],
    });
    const report = await runHealthMonitor(monitor, { mode: "ready" });
    expect(report.overallStatus).toBe("fail");
    expect(report).not.toHaveProperty("siteHash");
    expect(report.checks).toEqual({
      thrown: {
        name: "thrown",
        status: "fail",
        latencyMs: 0,
        error: "Health check failed",
      },
      rejected: {
        name: "rejected",
        status: "fail",
        latencyMs: 0,
        error: "Health check failed",
      },
      healthy,
    });
    expect(vi.getTimerCount()).toBe(0);
  });
  it("runs checks concurrently and applies both custom and default deadlines", async () => {
    vi.useFakeTimers();
    const stalled = (_context: HealthCheckContext) =>
      new Promise<ComponentHealth>(() => {});
    const custom = vi.fn(stalled);
    const byDefault = vi.fn(stalled);
    const quick = { name: "quick", status: "warn", latencyMs: 5 } as const;
    const finished = vi.fn();
    const monitor = createHealthMonitor({
      appVersion: "1.2.3",
      environment: "production",
      defaultTimeoutMs: 40,
      checks: [
        defineHealthCheck({
          name: "custom",
          mode: ["ready"],
          timeoutMs: 20,
          check: custom,
        }),
        defineHealthCheck({
          name: "default",
          mode: ["ready"],
          check: byDefault,
        }),
        defineHealthCheck({
          name: "quick",
          mode: ["ready"],
          async check() {
            await new Promise((resolve) => setTimeout(resolve, 5));
            finished();
            return quick;
          },
        }),
      ],
    });
    const pending = runHealthMonitor(monitor, { mode: "ready" });
    await vi.advanceTimersByTimeAsync(5);
    expect(finished).toHaveBeenCalledOnce();
    const customSignal = custom.mock.calls[0]?.[0].signal;
    const defaultSignal = byDefault.mock.calls[0]?.[0].signal;
    expect(customSignal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(15);
    expect(customSignal?.aborted).toBe(true);
    expect(defaultSignal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(20);
    expect(defaultSignal?.aborted).toBe(true);
    expect(await pending).toMatchObject({
      overallStatus: "fail",
      checks: {
        quick,
        custom: {
          name: "custom",
          status: "fail",
          latencyMs: 20,
          error: expect.any(String),
        },
        default: {
          name: "default",
          status: "fail",
          latencyMs: 40,
          error: expect.any(String),
        },
      },
    });
    expect(vi.getTimerCount()).toBe(0);
  });
  it("reports only checks registered for the requested mode", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-17T00:00:00Z"));
    const process = { name: "process", status: "pass", latencyMs: 0 } as const;
    const database = {
      name: "database",
      status: "warn",
      latencyMs: 5,
    } as const;
    const shared = { name: "shared", status: "pass", latencyMs: 1 } as const;
    const liveCheck = vi.fn(async () => process);
    const readyCheck = vi.fn(async () => database);
    const sharedCheck = vi.fn(async (_context: HealthCheckContext) => shared);
    const metadata = {
      appVersion: "1.2.3",
      environment: "production",
      siteHash: "sha256:example",
    };
    const options = {
      ...metadata,
      headers: { authorization: "private-token" },
      fit: { cloudId: "raw-cloud-id", email: "person@example.com" },
      checks: [
        defineHealthCheck({
          name: "process",
          mode: ["live"],
          check: liveCheck,
        }),
        defineHealthCheck({
          name: "database",
          mode: ["ready"],
          check: readyCheck,
        }),
        defineHealthCheck({
          name: "shared",
          mode: ["live", "ready"],
          check: sharedCheck,
        }),
      ],
    };
    const monitor = createHealthMonitor(options);
    const live = await runHealthMonitor(monitor, { mode: "live" });
    expect(readyCheck).not.toHaveBeenCalled();
    expect(JSON.parse(JSON.stringify(live))).toEqual({
      ...metadata,
      timestamp: "2026-12-17T00:00:00.000Z",
      overallStatus: "pass",
      checks: { process, shared },
    });

    const ready = await runHealthMonitor(monitor, { mode: "ready" });
    expect(liveCheck).toHaveBeenCalledTimes(1);
    expect(sharedCheck).toHaveBeenCalledTimes(2);
    expect(sharedCheck).toHaveBeenLastCalledWith({
      ...metadata,
      signal: expect.any(AbortSignal),
    });
    expect(ready).toMatchObject({
      overallStatus: "warn",
      checks: { database, shared },
    });
    expect(Object.keys(ready.checks)).toEqual(["database", "shared"]);
  });
});
