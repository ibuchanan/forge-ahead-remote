export type HealthStatus = "pass" | "warn" | "fail";
export type HealthCheckMode = "live" | "ready";

type JsonValue =
  | null
  | boolean
  | number
  | string
  | readonly JsonValue[]
  | { readonly [key: string]: JsonValue };

export interface ComponentHealth {
  readonly name: string;
  readonly status: HealthStatus;
  readonly latencyMs: number;
  readonly error?: string;
  readonly details?: Readonly<Record<string, JsonValue>>;
}

interface HealthMetadata {
  readonly appVersion: string;
  readonly environment: string;
  readonly siteHash?: string;
}

export interface SystemHealthReport extends HealthMetadata {
  readonly timestamp: string;
  readonly overallStatus: HealthStatus;
  readonly checks: Readonly<Record<string, ComponentHealth>>;
}

/** Map a health report to an HTTP response without sending it. */
export function toHealthHttpResponse(report: SystemHealthReport): {
  status: 200 | 503;
  body: SystemHealthReport;
} {
  return { status: report.overallStatus === "fail" ? 503 : 200, body: report };
}

export interface HealthCheckContext extends HealthMetadata {
  readonly signal?: AbortSignal;
}

export interface HealthCheck {
  readonly name: string;
  readonly mode: readonly HealthCheckMode[];
  readonly timeoutMs?: number;
  readonly check: (context: HealthCheckContext) => Promise<ComponentHealth>;
}

export interface HealthMonitorOptions extends HealthMetadata {
  readonly checks: readonly HealthCheck[];
  readonly defaultTimeoutMs?: number;
  /** How long to reuse a completed readiness report (default: 0, disabled). */
  readonly readinessTtlMs?: number;
  /** Epoch milliseconds for report timestamps and cache expiry. */
  readonly now?: () => number;
}

export interface HealthMonitor {
  readonly run: (
    mode: HealthCheckMode,
    force?: boolean,
  ) => Promise<SystemHealthReport>;
}

export function defineHealthCheck(options: HealthCheck): HealthCheck {
  return options;
}

const statusRank = { pass: 0, warn: 1, fail: 2 } as const;

async function runCheck(
  { name, check }: HealthCheck,
  metadata: HealthMetadata,
  timeoutMs: number,
): Promise<ComponentHealth> {
  const started = Date.now();
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<ComponentHealth>((resolve) => {
    timer = setTimeout(() => {
      resolve({
        name,
        status: "fail",
        latencyMs: Date.now() - started,
        error: "Health check timed out",
      });
      controller.abort();
    }, timeoutMs);
  });
  try {
    const result = await Promise.race([
      deadline,
      check({ ...metadata, signal: controller.signal }),
    ]);
    const { status, latencyMs, error, details } = result;
    return {
      name,
      status,
      latencyMs,
      ...(error === undefined ? {} : { error }),
      ...(details === undefined ? {} : { details }),
    };
  } catch {
    // Dependency errors can contain credentials and other private data.
    return {
      name,
      status: "fail",
      latencyMs: Date.now() - started,
      error: "Health check failed",
    };
  } finally {
    clearTimeout(timer);
  }
}

export function createHealthMonitor({
  appVersion,
  environment,
  siteHash,
  checks,
  defaultTimeoutMs = 1_000,
  readinessTtlMs = 0,
  now = () => Date.now(),
}: HealthMonitorOptions): HealthMonitor {
  const metadata = {
    appVersion,
    environment,
    ...(siteHash === undefined ? {} : { siteHash }),
  };
  async function runChecks(mode: HealthCheckMode): Promise<SystemHealthReport> {
    const timestamp = new Date(now()).toISOString();
    const components = await Promise.all(
      checks
        .filter((check) => check.mode.includes(mode))
        .map((check) =>
          runCheck(check, metadata, check.timeoutMs ?? defaultTimeoutMs),
        ),
    );
    return {
      ...metadata,
      timestamp,
      overallStatus: components.reduce<HealthStatus>(
        (worst, { status }) =>
          statusRank[status] > statusRank[worst] ? status : worst,
        "pass",
      ),
      checks: Object.fromEntries(
        components.map((component) => [component.name, component]),
      ),
    };
  }

  let cached: { report: SystemHealthReport; expiresAt: number } | undefined;
  let refreshing: Promise<SystemHealthReport> | undefined;
  return {
    async run(mode, force) {
      if (mode === "live") return runChecks(mode);
      if (!force && cached && now() < cached.expiresAt) return cached.report;
      if (refreshing) return refreshing;

      refreshing = runChecks(mode);
      try {
        const report = await refreshing;
        if (readinessTtlMs > 0) {
          cached = { report, expiresAt: now() + readinessTtlMs };
        }
        return report;
      } finally {
        refreshing = undefined;
      }
    },
  };
}

export function runHealthMonitor(
  monitor: HealthMonitor,
  { mode, force }: { readonly mode: HealthCheckMode; readonly force?: boolean },
): Promise<SystemHealthReport> {
  return monitor.run(mode, force);
}
