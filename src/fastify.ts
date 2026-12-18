import type { onRequestAsyncHookHandler } from "fastify";
import { notifyAuthOutcome, type OnAuthOutcome } from "./auth-outcome";
import type { ForgeRemoteContext } from "./context";
import {
  createForgeRemoteRequestValidator,
  type ForgeRemoteRequestValidatorOptions,
} from "./verify";

declare module "fastify" {
  interface FastifyRequest {
    forgeRemoteContext?: ForgeRemoteContext;
  }
}

export interface ForgeRemoteAuthHookOptions
  extends ForgeRemoteRequestValidatorOptions {
  /** Observe the verification outcome without awaiting the callback. */
  onAuthOutcome?: OnAuthOutcome;
}

/**
 * Fastify `onRequest` hook that validates a Forge Invocation Token and attaches
 * the resulting Forge Remote Context to the request.
 */
export function forgeRemoteAuthHook(
  options: ForgeRemoteAuthHookOptions = {},
): onRequestAsyncHookHandler {
  const { onAuthOutcome, ...validatorOptions } = options;
  const validate = createForgeRemoteRequestValidator(validatorOptions);

  return async (request, reply) => {
    const result = await validate(request.headers);

    if (result.isErr()) {
      notifyAuthOutcome(onAuthOutcome, result.error.outcome);
      const { status, body } = result.error.response;
      await reply.code(status).send(body);
      return;
    }

    request.forgeRemoteContext = result.value.context;
    notifyAuthOutcome(onAuthOutcome, result.value.outcome);
  };
}
