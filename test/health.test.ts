import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type ComponentHealth,
  createHealthMonitor,
  defineHealthCheck,
  type HealthCheckContext,
  runHealthMonitor,
} from "../src/health.js";

afterEach(() => vi.useRealTimers());

describe("runHealthMonitor", () => {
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
