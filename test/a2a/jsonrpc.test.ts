import { describe, expect, expectTypeOf, it } from "vitest";
import {
  createA2aErrorEnvelope,
  createA2aResponseEnvelope,
  encodeA2aStreamEnvelope,
  isJsonRpcResponse,
  JsonRpcEnvelopeFields,
  type JsonRpcRequest,
  type JsonRpcResponse,
} from "../../src/a2a";

describe("createA2aResponseEnvelope", () => {
  it("builds a success envelope carrying the request id and result", () => {
    const envelope = createA2aResponseEnvelope("request-1", {
      task: { id: "task-1" },
    });

    expect(envelope).toEqual({
      jsonrpc: "2.0",
      id: "request-1",
      result: { task: { id: "task-1" } },
    });
  });
});

describe("createA2aErrorEnvelope", () => {
  it("round-trips a parse error when the response ID is unknown", () => {
    const envelope = createA2aErrorEnvelope(null, -32700, "Parse error");
    const wire = JSON.parse(JSON.stringify(envelope));

    expect(wire).toEqual({
      jsonrpc: "2.0",
      id: null,
      error: { code: -32700, message: "Parse error" },
    });
    expect(isJsonRpcResponse(wire)).toBe(true);
  });

  it("builds an error envelope carrying the request id, code, and message", () => {
    const envelope = createA2aErrorEnvelope(
      "request-1",
      -32602,
      "Invalid params",
    );

    expect(envelope).toEqual({
      jsonrpc: "2.0",
      id: "request-1",
      error: { code: -32602, message: "Invalid params", data: undefined },
    });
  });
});

describe("isJsonRpcResponse", () => {
  it.each(["request-1", 0])("round-trips the known ID %s", (id) => {
    const success = createA2aResponseEnvelope(id, { ok: true });
    const failure = createA2aErrorEnvelope(id, -32602, "Invalid params");
    const wireSuccess = JSON.parse(JSON.stringify(success));
    const wireFailure = JSON.parse(JSON.stringify(failure));

    expect(isJsonRpcResponse(wireSuccess)).toBe(true);
    expect(isJsonRpcResponse(wireFailure)).toBe(true);
    expect(wireSuccess.id).toBe(id);
    expect(wireFailure.id).toBe(id);
  });

  it("rejects null IDs on success responses and in shared request fields", () => {
    expect(isJsonRpcResponse({ jsonrpc: "2.0", id: null, result: {} })).toBe(
      false,
    );
    expect(JsonRpcEnvelopeFields.id.safeParse(null).success).toBe(false);
    expectTypeOf<JsonRpcRequest["id"]>().toEqualTypeOf<string | number>();
    expectTypeOf<
      Parameters<typeof createA2aResponseEnvelope>[0]
    >().toEqualTypeOf<string | number>();
    expectTypeOf<{
      jsonrpc: "2.0";
      id: null;
      result: { ok: true };
    }>().not.toExtend<JsonRpcResponse>();
  });

  it("accepts a valid success envelope", () => {
    expect(
      isJsonRpcResponse(createA2aResponseEnvelope("request-1", { ok: true })),
    ).toBe(true);
  });

  it("accepts a valid error envelope", () => {
    expect(
      isJsonRpcResponse(
        createA2aErrorEnvelope("request-1", -32602, "Invalid params"),
      ),
    ).toBe(true);
  });

  it("rejects an envelope carrying both result and error", () => {
    expect(
      isJsonRpcResponse({
        jsonrpc: "2.0",
        id: "request-1",
        result: { ok: true },
        error: { code: -32602, message: "Invalid params" },
      }),
    ).toBe(false);
  });

  it("rejects an envelope carrying neither result nor error", () => {
    expect(isJsonRpcResponse({ jsonrpc: "2.0", id: "request-1" })).toBe(false);
  });

  it("rejects an envelope with the wrong jsonrpc version", () => {
    expect(
      isJsonRpcResponse({
        jsonrpc: "1.0",
        id: "request-1",
        result: { ok: true },
      }),
    ).toBe(false);
  });
});

describe("encodeA2aStreamEnvelope", () => {
  it("encodes a response envelope as an SSE-shaped data chunk string", () => {
    const envelope = createA2aResponseEnvelope("request-1", { ok: true });

    const chunk = encodeA2aStreamEnvelope(envelope);

    expect(chunk).toBe(`data: ${JSON.stringify(envelope)}\n\n`);
    expect(typeof chunk).toBe("string");
  });

  it("has no transport side effects: repeated calls return an equal string with no thrown side channel", () => {
    const envelope = createA2aErrorEnvelope(
      "request-1",
      -32602,
      "Invalid params",
    );

    const first = encodeA2aStreamEnvelope(envelope);
    const second = encodeA2aStreamEnvelope(envelope);

    expect(first).toBe(second);
  });
});
