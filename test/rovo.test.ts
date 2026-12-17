import {
  type Message,
  Role,
  SendMessageRequest,
  type Task,
  TaskState,
  type TaskStatusUpdateEvent,
} from "@a2a-js/sdk";
import { describe, expect, expectTypeOf, it } from "vitest";
import {
  formatRovoAgentConnectorResponse,
  formatRovoAgentConnectorTaskResponse,
  isRovoAgentConnectorRequest,
  projectRovoTaskStatusUpdates,
  type RovoPollingPresentationOptions,
} from "../src/rovo";

const immediate = {
  returnImmediately: true,
} satisfies RovoPollingPresentationOptions;

function makeTextPart(text: string) {
  return {
    content: { $case: "text" as const, value: text },
    metadata: {},
    filename: "",
    mediaType: "text/plain",
  };
}

function makeMessage(messageId: string, parts: Message["parts"] = []): Message {
  return {
    messageId,
    contextId: "",
    taskId: "",
    role: Role.ROLE_AGENT,
    parts,
    metadata: {},
    extensions: [],
    referenceTaskIds: [],
  };
}

function makeStatusEvent(state: TaskState, text: string) {
  return {
    taskId: "task-123",
    contextId: "ctx-456",
    metadata: { trace: "update" },
    status: {
      state,
      timestamp: "2026-01-01T00:00:00.000Z",
      message: {
        ...makeMessage("msg-1", [makeTextPart(text)]),
        metadata: { source: "agent" },
      },
    },
  } satisfies TaskStatusUpdateEvent;
}

function expectUnchangedUpdates(source: readonly TaskStatusUpdateEvent[]) {
  const result = projectRovoTaskStatusUpdates(source, immediate);
  expect(result).not.toBe(source);
  expect(result).toHaveLength(source.length);
  for (const [index, event] of source.entries()) {
    expect(result[index]).toBe(event);
  }
}

describe("projectRovoTaskStatusUpdates", () => {
  it("keeps the Jira polling policy out of the provider-neutral A2A subpath", async () => {
    expect(await import("../src/a2a")).not.toHaveProperty(
      "projectRovoTaskStatusUpdates",
    );
  });

  it.each([undefined, {}, { returnImmediately: false }])(
    "returns an untouched shallow copy without opt-in (%j)",
    (options) => {
      const source = [
        makeStatusEvent(TaskState.TASK_STATE_WORKING, "Checking access"),
        makeStatusEvent(
          TaskState.TASK_STATE_INPUT_REQUIRED,
          "Choose a project",
        ),
      ];
      const result = projectRovoTaskStatusUpdates(source, options);

      expect(result).not.toBe(source);
      expect(result).toHaveLength(source.length);
      for (const [index, event] of source.entries()) {
        expect(result[index]).toBe(event);
      }
    },
  );

  it("returns a distinct empty array even with opt-in", () => {
    const source: readonly TaskStatusUpdateEvent[] = [];
    const result = projectRovoTaskStatusUpdates(source, immediate);

    expect(result).not.toBe(source);
    expect(result).toEqual([]);
  });

  it.each([
    TaskState.TASK_STATE_INPUT_REQUIRED,
    TaskState.TASK_STATE_AUTH_REQUIRED,
  ])("never rewrites an explicit initial pause (%s)", (state) => {
    const pause = makeStatusEvent(state, "Action required");
    const result = projectRovoTaskStatusUpdates([pause], immediate);

    expect(result).toHaveLength(1);
    expect(result[0]).toBe(pause);
    expect(pause.status?.message?.parts).toEqual([
      makeTextPart("Action required"),
    ]);
  });

  it("marks the cloned pause without changing its other fields or the source", () => {
    const source = [
      makeStatusEvent(TaskState.TASK_STATE_WORKING, "Checking access"),
      makeStatusEvent(TaskState.TASK_STATE_INPUT_REQUIRED, "Choose a project"),
    ];
    const before = structuredClone(source);
    const [, originalPause] = before;

    const once = projectRovoTaskStatusUpdates(source, immediate);
    const twice = projectRovoTaskStatusUpdates(once, immediate);

    expect(twice).not.toBe(once);
    expect(twice).toStrictEqual(once);
    expect(source).toStrictEqual(before);
    expect(once[1]).toMatchObject({
      ...originalPause,
      status: {
        ...originalPause.status,
        message: {
          ...originalPause.status?.message,
          parts: [makeTextPart("Checking access\n\nChoose a project")],
        },
      },
    });
    expect(Object.keys(once[1]?.status?.message?.metadata ?? {})).toEqual(
      expect.arrayContaining([expect.stringMatching(/^forge-ahead\//)]),
    );
  });

  it("compacts later input and auth pairs in order without losing the initial update", () => {
    const initial = makeStatusEvent(TaskState.TASK_STATE_WORKING, "Starting");
    const firstPause = makeStatusEvent(
      TaskState.TASK_STATE_INPUT_REQUIRED,
      "Pick a repo",
    );
    const progress = makeStatusEvent(
      TaskState.TASK_STATE_WORKING,
      "Checking access",
    );
    const auth = makeStatusEvent(
      TaskState.TASK_STATE_AUTH_REQUIRED,
      "Authorize",
    );
    const resumed = makeStatusEvent(
      TaskState.TASK_STATE_WORKING,
      "Reading settings",
    );
    const input = makeStatusEvent(
      TaskState.TASK_STATE_INPUT_REQUIRED,
      "Pick a branch",
    );
    const done = makeStatusEvent(TaskState.TASK_STATE_COMPLETED, "Done");
    const source = [initial, firstPause, progress, auth, resumed, input, done];
    const before = structuredClone(source);

    const result = projectRovoTaskStatusUpdates(source, immediate);

    expect(result).toHaveLength(5);
    expect(result[0]).toBe(initial);
    expect(
      result
        .slice(1, 4)
        .map((event) => [
          event.status?.state,
          event.status?.message?.parts[0]?.content,
        ]),
    ).toEqual([
      [
        TaskState.TASK_STATE_INPUT_REQUIRED,
        { $case: "text", value: "Starting\n\nPick a repo" },
      ],
      [
        TaskState.TASK_STATE_AUTH_REQUIRED,
        { $case: "text", value: "Checking access\n\nAuthorize" },
      ],
      [
        TaskState.TASK_STATE_INPUT_REQUIRED,
        { $case: "text", value: "Reading settings\n\nPick a branch" },
      ],
    ]);
    expect(result[2]).not.toBe(auth);
    expect(result[3]).not.toBe(input);
    expect(result[4]).toBe(done);
    expect(projectRovoTaskStatusUpdates(result, immediate)).toStrictEqual(
      result,
    );
    expect(source).toStrictEqual(before);
  });

  it.each([
    ["missing", undefined],
    ["zero-part", []],
    ["multipart", [makeTextPart("One"), makeTextPart("Two")]],
    [
      "non-text",
      [{ ...makeTextPart(""), content: { $case: "data", value: {} } }],
    ],
    ["empty", [makeTextPart("")]],
    ["whitespace-only", [makeTextPart(" \t\n")]],
  ] satisfies [string, Message["parts"] | undefined][])(
    "preserves a later pair when either message is %s",
    (_name, parts) => {
      const initial = makeStatusEvent(TaskState.TASK_STATE_SUBMITTED, "Queued");
      const working = makeStatusEvent(
        TaskState.TASK_STATE_WORKING,
        "Checking access",
      );
      const pause = makeStatusEvent(
        TaskState.TASK_STATE_AUTH_REQUIRED,
        "Authorize",
      );
      const message =
        parts === undefined ? undefined : makeMessage("ineligible", parts);

      for (const source of [
        [
          initial,
          { ...working, status: { ...working.status, message } },
          pause,
        ],
        [initial, working, { ...pause, status: { ...pause.status, message } }],
      ]) {
        expectUnchangedUpdates(source);
      }
    },
  );

  it("does not compact across intervening states or reinterpret other state pairs", () => {
    const queued = makeStatusEvent(TaskState.TASK_STATE_SUBMITTED, "Queued");
    const working = makeStatusEvent(TaskState.TASK_STATE_WORKING, "Progress");
    const input = makeStatusEvent(
      TaskState.TASK_STATE_INPUT_REQUIRED,
      "Choose",
    );
    const done = makeStatusEvent(TaskState.TASK_STATE_COMPLETED, "Done");
    expectUnchangedUpdates([queued, input, working, done, input]);
  });

  it("preserves a later working update next to an already projected pause", () => {
    const working = makeStatusEvent(
      TaskState.TASK_STATE_WORKING,
      "Checking access",
    );
    const pause = makeStatusEvent(
      TaskState.TASK_STATE_AUTH_REQUIRED,
      "Authorize",
    );
    const [, projectedPause] = projectRovoTaskStatusUpdates(
      [working, pause],
      immediate,
    );
    expectUnchangedUpdates([pause, working, projectedPause]);
  });

  it.each([
    ["input", TaskState.TASK_STATE_INPUT_REQUIRED],
    ["auth", TaskState.TASK_STATE_AUTH_REQUIRED],
  ] as const)(
    "keeps the initial working update and folds its text into the %s pause",
    (_name, state) => {
      const working = makeStatusEvent(
        TaskState.TASK_STATE_WORKING,
        "Checking access",
      );
      const pause = makeStatusEvent(state, "Choose a project");
      const done = makeStatusEvent(TaskState.TASK_STATE_COMPLETED, "Done");
      const source = [working, pause, done];

      const result = projectRovoTaskStatusUpdates(source, immediate);

      expect(result).not.toBe(source);
      expect(result).toHaveLength(3);
      expect(result[0]).toBe(working);
      expect(result[1]).not.toBe(pause);
      expect(result[1]?.status?.message?.parts[0]?.content).toEqual({
        $case: "text",
        value: "Checking access\n\nChoose a project",
      });
      expect(result[2]).toBe(done);
    },
  );
});

function makeTask(
  state: TaskState = TaskState.TASK_STATE_SUBMITTED,
  messageId = "msg-1",
  parts: Message["parts"] = [makeTextPart("Working on it")],
): Task {
  return {
    id: "task-123",
    contextId: "ctx-456",
    status: {
      state,
      message: makeMessage(messageId, parts),
      timestamp: "2026-01-01T00:00:00.000Z",
    },
    artifacts: [],
    history: [],
    metadata: {},
  };
}

// Both SDK 1.x JSON-RPC transport methods encode params with SendMessageRequest.toJSON.
// The two method names and returnImmediately flow are Jira consumer cases
// (forge-remote-consumer-contracts.md, Stage 3; rovo-jira-polling-presentation.md).
const sdkSendMethods = ["SendMessage", "SendStreamingMessage"] as const;

function sdkSendRequest(method: (typeof sdkSendMethods)[number]) {
  return {
    jsonrpc: "2.0",
    id: method === "SendMessage" ? "request-1" : 2,
    method,
    params: SendMessageRequest.toJSON({
      tenant: "",
      metadata: undefined,
      message: {
        ...makeMessage("message-1", [makeTextPart("hello")]),
        role: Role.ROLE_USER,
      },
      configuration: {
        acceptedOutputModes: ["text/plain"],
        taskPushNotificationConfig: undefined,
        returnImmediately: method === "SendMessage",
      },
    }),
  };
}

describe("isRovoAgentConnectorRequest", () => {
  it.each(sdkSendMethods)("recognizes an SDK-encoded %s request", (method) => {
    const request: unknown = sdkSendRequest(method);
    if (!isRovoAgentConnectorRequest(request) || request.method !== method) {
      throw new Error(`Expected a ${method} request`);
    }
    expectTypeOf(request.params.message.role).toEqualTypeOf<
      "ROLE_USER" | "ROLE_AGENT"
    >();
    expect(request.params.message.messageId).toBe("message-1");
    const response = formatRovoAgentConnectorResponse(
      request.id,
      makeTask(),
      "ctx-456",
    );
    expectTypeOf(response.id).toEqualTypeOf<string | number>();
    expect(response).toMatchObject({
      jsonrpc: "2.0",
      id: method === "SendMessage" ? "request-1" : 2,
      result: { task: { id: "task-123", contextId: "ctx-456" } },
    });
  });

  it.each(sdkSendMethods)("rejects malformed %s params", (method) => {
    const request = sdkSendRequest(method);
    const message = { messageId: "message-1", role: "ROLE_USER" };
    for (const params of [
      {},
      { message: null },
      { message: { ...message, parts: [{ kind: "text" }] } },
      { message: { ...message, parts: [{ text: 42 }] } },
      {
        message: {
          ...message,
          parts: [{ text: "hello", url: "https://example.com" }],
        },
      },
      {
        message: { ...message, parts: [{ text: "hello" }] },
        configuration: { returnImmediately: "true" },
      },
    ]) {
      expect(
        isRovoAgentConnectorRequest({ ...request, params }),
        JSON.stringify(params),
      ).toBe(false);
    }
  });

  it("accepts a valid message/send request", () => {
    expect(
      isRovoAgentConnectorRequest({
        jsonrpc: "2.0",
        id: 1,
        method: "message/send",
        params: {
          message: {
            role: "user",
            parts: [{ kind: "text", text: "hello" }],
            messageId: "message-1",
            kind: "message",
          },
        },
      }),
    ).toBe(true);
  });

  it("accepts a valid tasks/get request using the standard A2A id parameter", () => {
    expect(
      isRovoAgentConnectorRequest({
        jsonrpc: "2.0",
        id: 1,
        method: "tasks/get",
        params: { id: "task-xyz", historyLength: 0 },
      }),
    ).toBe(true);
  });

  it("rejects a tasks/get request using taskId instead of the standard id parameter", () => {
    expect(
      isRovoAgentConnectorRequest({
        jsonrpc: "2.0",
        id: 1,
        method: "tasks/get",
        params: { taskId: "task-xyz" },
      }),
    ).toBe(false);
  });

  it("accepts a valid tasks/cancel request using the standard A2A id parameter", () => {
    expect(
      isRovoAgentConnectorRequest({
        jsonrpc: "2.0",
        id: 1,
        method: "tasks/cancel",
        params: { id: "task-xyz" },
      }),
    ).toBe(true);
  });

  it("rejects a tasks/cancel request using taskId instead of the standard id parameter", () => {
    expect(
      isRovoAgentConnectorRequest({
        jsonrpc: "2.0",
        id: 1,
        method: "tasks/cancel",
        params: { taskId: "task-xyz" },
      }),
    ).toBe(false);
  });

  it("accepts a valid tasks/resubscribe request using the standard A2A id parameter", () => {
    expect(
      isRovoAgentConnectorRequest({
        jsonrpc: "2.0",
        id: 1,
        method: "tasks/resubscribe",
        params: { id: "task-xyz" },
      }),
    ).toBe(true);
  });

  it("rejects a tasks/resubscribe request using taskId instead of the standard id parameter", () => {
    expect(
      isRovoAgentConnectorRequest({
        jsonrpc: "2.0",
        id: 1,
        method: "tasks/resubscribe",
        params: { taskId: "task-xyz" },
      }),
    ).toBe(false);
  });

  it("rejects a request with an unrecognized method", () => {
    expect(
      isRovoAgentConnectorRequest({
        jsonrpc: "2.0",
        id: 1,
        method: "tasks/list",
        params: {},
      }),
    ).toBe(false);
  });
});

describe("formatRovoAgentConnectorTaskResponse", () => {
  it("preserves the task id and uses the provided contextId, not the task's own", () => {
    const task = makeTask();

    const formatted = formatRovoAgentConnectorTaskResponse(
      task,
      "ctx-override",
    );

    expect(formatted.id).toBe("task-123");
    expect(formatted.contextId).toBe("ctx-override");
  });

  it("preserves the task status state and timestamp", () => {
    const task = makeTask(TaskState.TASK_STATE_WORKING);

    const formatted = formatRovoAgentConnectorTaskResponse(task, "ctx-1");

    expect(formatted.status?.state).toBe(TaskState.TASK_STATE_WORKING);
    expect(formatted.status?.timestamp).toBe("2026-01-01T00:00:00.000Z");
  });

  it("sets the formatted message role to agent", () => {
    const task = makeTask();
    if (task.status?.message) {
      task.status.message.role = Role.ROLE_USER;
    }

    const formatted = formatRovoAgentConnectorTaskResponse(task, "ctx-1");

    expect(formatted.status?.message?.role).toBe(Role.ROLE_AGENT);
  });

  it("uses the message's messageId when present", () => {
    const task = makeTask(TaskState.TASK_STATE_SUBMITTED, "my-message-id");

    const formatted = formatRovoAgentConnectorTaskResponse(task, "ctx-1");

    expect(formatted.status?.message?.messageId).toBe("my-message-id");
  });

  it("falls back to the task id when messageId is empty", () => {
    const task = makeTask(TaskState.TASK_STATE_SUBMITTED, "");

    const formatted = formatRovoAgentConnectorTaskResponse(task, "ctx-1");

    expect(formatted.status?.message?.messageId).toBe("task-123");
  });

  it("propagates message parts unchanged", () => {
    const task = makeTask();

    const formatted = formatRovoAgentConnectorTaskResponse(task, "ctx-1");

    expect(formatted.status?.message?.parts).toEqual([
      makeTextPart("Working on it"),
    ]);
  });

  it("embeds taskId and contextId in the formatted message", () => {
    const task = makeTask();

    const formatted = formatRovoAgentConnectorTaskResponse(
      task,
      "ctx-override",
    );

    expect(formatted.status?.message?.taskId).toBe("task-123");
    expect(formatted.status?.message?.contextId).toBe("ctx-override");
  });
});

describe("formatRovoAgentConnectorResponse", () => {
  it("wraps a completed SendMessage task with its matching agent message", () => {
    const task = makeTask(TaskState.TASK_STATE_COMPLETED, "agent-message-123", [
      makeTextPart("Minimal connector is working."),
    ]);

    const response = formatRovoAgentConnectorResponse(
      "request-1",
      task,
      "ctx-override",
    );

    expect(response).toMatchObject({
      jsonrpc: "2.0",
      id: "request-1",
      result: {
        task: {
          id: "task-123",
          contextId: "ctx-override",
          status: {
            state: TaskState.TASK_STATE_COMPLETED,
            message: {
              role: Role.ROLE_AGENT,
              messageId: "agent-message-123",
              taskId: "task-123",
              contextId: "ctx-override",
              parts: [makeTextPart("Minimal connector is working.")],
            },
          },
        },
      },
    });
  });
});
