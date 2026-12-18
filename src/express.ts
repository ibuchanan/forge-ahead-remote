import {
  ServerCallContext,
  type ServerCallContextBuilder,
  type User,
} from "@a2a-js/sdk/server";
import { type Request, type RequestHandler, Router } from "express";
import { notifyAuthOutcome, type OnAuthOutcome } from "./auth-outcome";
import { extractCloudId } from "./cloud-id";
import {
  type ForgeRemoteContext,
  type ForwardedForgeToken,
  getForgeApiBaseUrl,
} from "./context";
import {
  type HealthCheckMode,
  type HealthMonitor,
  runHealthMonitor,
  toHealthHttpResponse,
} from "./health";
import {
  createForgeRemoteRequestValidator,
  type ForgeRemoteRequestValidatorOptions,
} from "./verify";

/** Serve liveness and readiness probes without adding authentication. */
export function createHealthRouter(monitor: HealthMonitor): Router {
  const router = Router();
  const probe =
    (mode: HealthCheckMode): RequestHandler =>
    async (_req, res, next) => {
      try {
        const report = await runHealthMonitor(monitor, { mode });
        const { status, body } = toHealthHttpResponse(report);
        res.status(status).json(body);
      } catch (error) {
        next(error);
      }
    };

  router.get("/livez", probe("live"));
  router.get("/readyz", probe("ready"));
  return router;
}

/**
 * Express request type that carries the verified Forge Remote Context.
 */
export interface ForgeRemoteRequest extends Request {
  forgeRemoteContext?: ForgeRemoteContext;
}

export interface ForgeRemoteAuthMiddlewareOptions
  extends ForgeRemoteRequestValidatorOptions {
  /** Observe the verification outcome without awaiting the callback. */
  onAuthOutcome?: OnAuthOutcome;
}

class ForgeRemoteUser implements User {
  readonly #context: ForgeRemoteContext;

  constructor(
    context: ForgeRemoteContext,
    private readonly principal: string | undefined,
  ) {
    this.#context = context;
  }

  static contextOf(user: User | undefined): ForgeRemoteContext | undefined {
    return user !== undefined && #context in user ? user.#context : undefined;
  }

  get isAuthenticated(): boolean {
    return this.principal !== undefined;
  }

  get userName(): string {
    return this.principal ?? "";
  }

  get forgeRemoteContext(): ForgeRemoteContext {
    return this.#context;
  }
}

/** Verified invocation data for outbound Jira callbacks. Not for logging. */
export interface ForgeRemoteCallbackContext {
  readonly cloudId?: string;
  readonly invokerId?: string;
  readonly apiBaseUrl?: string;
  readonly userToken?: ForwardedForgeToken;
}

/**
 * Read the callback inputs from an A2A user produced by the verified adapter.
 * Missing inputs are omitted. This view carries a credential and is not a log
 * projection.
 */
export function getForgeRemoteContext(
  user: User | undefined,
): ForgeRemoteCallbackContext | undefined {
  const context = ForgeRemoteUser.contextOf(user);
  if (context === undefined) {
    return undefined;
  }
  const { fit, forwardedTokens } = context;
  const cloudId = getInvocationCloudId(context);
  const invokerId = getInvocationPrincipal(context);
  const apiBaseUrl = getForgeApiBaseUrl(fit);
  const userToken = forwardedTokens?.user;
  return {
    ...(cloudId !== undefined && { cloudId }),
    ...(invokerId !== undefined && { invokerId }),
    ...(apiBaseUrl !== undefined && { apiBaseUrl }),
    ...(userToken !== undefined && { userToken }),
  };
}

/**
 * Express middleware that validates a Forge Invocation Token and attaches the
 * resulting {@link ForgeRemoteContext} to the request as `forgeRemoteContext`.
 *
 * Token rejections return 401, JWKS retrieval failures return 502, and
 * unexpected verification failures return 500.
 */
export function forgeRemoteAuthMiddleware(
  options: ForgeRemoteAuthMiddlewareOptions = {},
): RequestHandler {
  const { onAuthOutcome, ...validatorOptions } = options;
  const validate = createForgeRemoteRequestValidator(validatorOptions);

  return async (req, res, next) => {
    const forgeReq = req as ForgeRemoteRequest;
    const result = await validate(forgeReq.headers);

    if (result.isErr()) {
      notifyAuthOutcome(onAuthOutcome, result.error.outcome);
      const { status, body } = result.error.response;
      res.status(status).json(body);
      return;
    }

    forgeReq.forgeRemoteContext = result.value.context;
    notifyAuthOutcome(onAuthOutcome, result.value.outcome);
    next();
  };
}

/**
 * A2A {@link UserBuilder} that reads the attached
 * {@link ForgeRemoteContext}. A nonempty string FIT `principal` becomes the
 * authenticated user's `userName`; otherwise there is no authenticated A2A user.
 */
export async function forgeRemoteUserBuilder(
  req: ForgeRemoteRequest,
): Promise<User> {
  const { UnauthenticatedUser } = await import("@a2a-js/sdk/server");
  const context = req.forgeRemoteContext;
  if (context === undefined) {
    return new UnauthenticatedUser();
  }
  return new ForgeRemoteUser(context, getInvocationPrincipal(context));
}

function getInvocationPrincipal(
  context: ForgeRemoteContext,
): string | undefined {
  const principal = context.fit.principal;
  return typeof principal === "string" && principal !== ""
    ? principal
    : undefined;
}

function getInvocationCloudId(context: ForgeRemoteContext): string | undefined {
  const fitContext = context.fit.context as { cloudId?: unknown } | undefined;
  const id = fitContext?.cloudId;
  return extractCloudId(typeof id === "string" ? id : undefined);
}

/**
 * A2A {@link ServerCallContextBuilder} that sets the A2A tenant to the
 * site identifier from the authenticated user's FIT `context.cloudId`.
 * Missing or unsupported identifiers leave the tenant unset.
 */
export function forgeRemoteServerCallContextBuilder(): ServerCallContextBuilder {
  return (options) => {
    const context = ForgeRemoteUser.contextOf(options.user);
    const tenant =
      context === undefined ? undefined : getInvocationCloudId(context);
    return new ServerCallContext({ ...options, tenant });
  };
}

/**
 * @deprecated Use the interface-specific {@link ForgeRemoteRequest} instead.
 */
/**
 * @deprecated Use the explicit middleware return type instead.
 */
export type { Request, RequestHandler } from "express";
