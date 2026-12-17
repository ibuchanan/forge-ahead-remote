import type { TaskStatusUpdateEvent } from "@a2a-js/sdk";
import { z } from "zod";
import {
  createA2aResponseEnvelope,
  JsonRpcEnvelopeFields,
  type Message,
  Role,
  type Task,
  TaskState,
} from "./a2a";

export type RovoPollingPresentationOptions = {
  /** Opt in when synchronously returning a paused task for Jira polling. */
  readonly returnImmediately?: boolean;
};

const pollingCompactionKey = "forge-ahead/rovo-jira-polling-presentation";
const pollingCompactionVersion = 1;

function singleTextPart(message: Message | undefined) {
  const part = message?.parts.length === 1 ? message.parts[0] : undefined;
  const content = part?.content;
  if (part && content?.$case === "text" && content.value.trim() !== "") {
    return { part, text: content.value };
  }
}

function compactPollingPair(
  working: TaskStatusUpdateEvent,
  pause: TaskStatusUpdateEvent | undefined,
): TaskStatusUpdateEvent | undefined {
  const status = pause?.status;
  const message = status?.message;
  if (
    working.status?.state !== TaskState.TASK_STATE_WORKING ||
    !pause ||
    (status?.state !== TaskState.TASK_STATE_INPUT_REQUIRED &&
      status?.state !== TaskState.TASK_STATE_AUTH_REQUIRED) ||
    !message ||
    message.metadata?.[pollingCompactionKey] === pollingCompactionVersion
  ) {
    return;
  }

  const progress = singleTextPart(working.status.message);
  const prompt = singleTextPart(message);
  if (!progress || !prompt) return;

  return {
    ...pause,
    status: {
      ...status,
      message: {
        ...message,
        metadata: {
          ...message.metadata,
          [pollingCompactionKey]: pollingCompactionVersion,
        },
        parts: [
          {
            ...prompt.part,
            content: {
              $case: "text",
              value: `${progress.text}\n\n${prompt.text}`,
            },
          },
        ],
      },
    },
  };
}

/**
 * Projects A2A task-status updates for Jira/Rovo polling, not streaming.
 * Set `returnImmediately` to compact adjacent single-text working-to-pause pairs.
 * The first update is never changed or removed.
 */
export function projectRovoTaskStatusUpdates(
  events: readonly TaskStatusUpdateEvent[],
  options?: RovoPollingPresentationOptions,
): TaskStatusUpdateEvent[] {
  if (options?.returnImmediately !== true) return [...events];

  const result: TaskStatusUpdateEvent[] = [];
  for (let index = 0; index < events.length; index++) {
    const current = events[index];
    const compacted = compactPollingPair(current, events[index + 1]);
    if (!compacted || index === 0) result.push(current);
    if (compacted) {
      result.push(compacted);
      index++;
    }
  }
  return result;
}

export interface SendMessageParams {
  message: Message;
}

/**
 * Jira sends the standard A2A `TaskQueryParams` shape (`id`, optional
 * `historyLength`) for tasks/get, not `taskId`.
 */
export interface GetTaskParams {
  id: string;
  historyLength?: number;
}

/**
 * Jira sends the standard A2A `TaskIdParams` shape (`id`) for tasks/cancel,
 * not `taskId`.
 */
export interface CancelTaskParams {
  id: string;
}

/**
 * Jira sends the standard A2A `TaskIdParams` shape (`id`) for
 * tasks/resubscribe, not `taskId`.
 */
export interface ResubscribeTaskParams {
  id: string;
}

interface LegacyRovoAgentConnectorRequest {
  jsonrpc: "2.0";
  id: string | number;
  method: "message/send" | "tasks/get" | "tasks/cancel" | "tasks/resubscribe";
  params:
    | SendMessageParams
    | GetTaskParams
    | CancelTaskParams
    | ResubscribeTaskParams;
}

/** A2A v1 SendMessage response envelope containing a single task. */
export type RovoAgentConnectorResponse = ReturnType<
  typeof createA2aResponseEnvelope<{ task: Task }>
>;

const jsonObjectSchema = z.record(z.string(), z.unknown());
const sdkWirePartSchema = z
  .object({
    text: z.string().optional(),
    raw: z.string().optional(),
    url: z.string().optional(),
    data: z.unknown().optional(),
    metadata: jsonObjectSchema.optional(),
    filename: z.string().optional(),
    mediaType: z.string().optional(),
  })
  .refine(
    ({ text, raw, url, data }) =>
      [text, raw, url, data].filter((value) => value !== undefined).length ===
      1,
  );

const sdkSendRequestSchema = z
  .object({
    ...JsonRpcEnvelopeFields,
    method: z.literal(["SendMessage", "SendStreamingMessage"]),
    params: z
      .object({
        tenant: z.string().optional(),
        message: z.object({
          messageId: z.string().min(1),
          role: z.literal(["ROLE_USER", "ROLE_AGENT"]),
          parts: z.array(sdkWirePartSchema).min(1),
          contextId: z.string().optional(),
          taskId: z.string().optional(),
          metadata: jsonObjectSchema.optional(),
          extensions: z.array(z.string()).optional(),
          referenceTaskIds: z.array(z.string()).optional(),
        }),
        configuration: z
          .object({
            acceptedOutputModes: z.array(z.string()).optional(),
            historyLength: z.number().int().optional(),
            returnImmediately: z.boolean().optional(),
            taskPushNotificationConfig: jsonObjectSchema.optional(),
          })
          .optional(),
        metadata: jsonObjectSchema.optional(),
      })
      .strict(),
  })
  .strict();

export type RovoAgentConnectorRequest =
  LegacyRovoAgentConnectorRequest | z.infer<typeof sdkSendRequestSchema>;

export type RovoAgentConnectorMethod = RovoAgentConnectorRequest["method"];

const RovoAgentConnectorRequestSchema = z.union([
  sdkSendRequestSchema,
  z
    .object({
      ...JsonRpcEnvelopeFields,
      method: z.literal("message/send"),
      params: z.object({ message: z.unknown() }).strict(),
    })
    .strict(),
  z
    .object({
      ...JsonRpcEnvelopeFields,
      method: z.literal("tasks/get"),
      params: z
        .object({
          id: z.string(),
          historyLength: z.number().optional(),
        })
        .strict(),
    })
    .strict(),
  z
    .object({
      ...JsonRpcEnvelopeFields,
      method: z.literal("tasks/cancel"),
      params: z.object({ id: z.string() }).strict(),
    })
    .strict(),
  z
    .object({
      ...JsonRpcEnvelopeFields,
      method: z.literal("tasks/resubscribe"),
      params: z.object({ id: z.string() }).strict(),
    })
    .strict(),
]);

export function isRovoAgentConnectorRequest(
  request: unknown,
): request is RovoAgentConnectorRequest {
  return RovoAgentConnectorRequestSchema.safeParse(request).success;
}

function resolveMessageId(task: Task): string {
  const message = task.status?.message;
  if (message === undefined) {
    return task.id;
  }
  const candidate = message.messageId;
  if (candidate === undefined || candidate === "") {
    return task.id;
  }
  return candidate;
}

/**
 * Formats an `@a2a-js/sdk` `Task` into the Jira/Rovo remote-agent connector
 * response shape.
 *
 * The result is still an `@a2a-js/sdk`-compatible `Task`, but the message is
 * rewritten to use the agent role and to embed the task/context identifiers
 * that Jira expects.
 */
export function formatRovoAgentConnectorTaskResponse(
  task: Task,
  contextId: string,
): Task {
  const messageId = resolveMessageId(task);
  const baseMessage = task.status?.message;

  return {
    ...task,
    contextId,
    status: {
      state: task.status?.state ?? TaskState.TASK_STATE_UNSPECIFIED,
      message: {
        messageId,
        taskId: task.id,
        contextId,
        role: Role.ROLE_AGENT,
        parts: baseMessage?.parts ?? [],
        metadata: baseMessage?.metadata,
        extensions: baseMessage?.extensions ?? [],
        referenceTaskIds: baseMessage?.referenceTaskIds ?? [],
      },
      timestamp: task.status?.timestamp,
    },
  };
}

export function formatRovoAgentConnectorResponse(
  id: string | number,
  task: Task,
  contextId: string,
): RovoAgentConnectorResponse {
  return createA2aResponseEnvelope(id, {
    task: formatRovoAgentConnectorTaskResponse(task, contextId),
  });
}
