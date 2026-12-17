import type { onRequestAsyncHookHandler } from "fastify";
import { notifyAuthOutcome, type OnAuthOutcome } from "./auth-outcome";
import type { ForgeRemoteContext } from "./context";
import {
  type ForgeRemoteRequestHeaders,
  toHttpAuthFailureResponse,
  validateAuthConfiguration,
  type ValidateAuthHeaderOptions,
  validateForgeRemoteRequest,
} from "./verify";

declare module "fastify" {
  interface FastifyRequest {
    forgeRemoteContext?: ForgeRemoteContext;
  }
}

export interface ForgeRemoteAuthHookOptions extends ValidateAuthHeaderOptions {
  /** Header name for the forwarded Forge system OAuth token. */
  systemTokenHeader?: string;
  /** Header name for the forwarded Forge user OAuth token. */
  userTokenHeader?: string;
  /** Observe the verification outcome without awaiting the callback. */
  onAuthOutcome?: OnAuthOutcome;
}

const DEFAULT_SYSTEM_TOKEN_HEADER = "x-forge-oauth-system";
const DEFAULT_USER_TOKEN_HEADER = "x-forge-oauth-user";

function readHeader(
  headers: Record<string, string | string[] | undefined>,
  name: string,
): string | undefined {
  const value = headers[name.toLowerCase()];
  return Array.isArray(value) ? value[0] : value;
}

/**
 * Fastify `onRequest` hook that validates a Forge Invocation Token and attaches
 * the resulting Forge Remote Context to the request.
 */
export function forgeRemoteAuthHook(
  options: ForgeRemoteAuthHookOptions = {},
): onRequestAsyncHookHandler {
  validateAuthConfiguration(options);
  const systemTokenHeader =
    options.systemTokenHeader ?? DEFAULT_SYSTEM_TOKEN_HEADER;
  const userTokenHeader = options.userTokenHeader ?? DEFAULT_USER_TOKEN_HEADER;

  return async (request, reply) => {
    const { onAuthOutcome, ...verificationOptions } = options;
    const headers: ForgeRemoteRequestHeaders = {
      authorization: readHeader(request.headers, "authorization"),
      appSystemToken: readHeader(request.headers, systemTokenHeader),
      appUserToken: readHeader(request.headers, userTokenHeader),
    };
    const result = await validateForgeRemoteRequest({
      ...verificationOptions,
      headers,
    });

    if (result.isErr()) {
      const { status, body } = toHttpAuthFailureResponse(result.error);
      if (status === 401) {
        notifyAuthOutcome(onAuthOutcome, {
          event: "remote.auth.rejected",
          reason: "authentication-rejected",
          status,
        });
      } else if (status === 502) {
        notifyAuthOutcome(onAuthOutcome, {
          event: "remote.auth.rejected",
          reason: "verification-unavailable",
          status,
        });
      }
      await reply.code(status).send(body);
      return;
    }

    request.forgeRemoteContext = result.value;
    notifyAuthOutcome(onAuthOutcome, { event: "remote.auth.accepted" });
  };
}
