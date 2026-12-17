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
}

export interface HealthMonitor {
  readonly run: (mode: HealthCheckMode) => Promise<SystemHealthReport>;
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
}: HealthMonitorOptions): HealthMonitor {
  const metadata = {
    appVersion,
    environment,
    ...(siteHash === undefined ? {} : { siteHash }),
  };
  return {
    async run(mode) {
      const timestamp = new Date().toISOString();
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
    },
  };
}

export function runHealthMonitor(
  monitor: HealthMonitor,
  { mode }: { readonly mode: HealthCheckMode },
): Promise<SystemHealthReport> {
  return monitor.run(mode);
}
