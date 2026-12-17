import { describe, expect, it } from "vitest";
import { validateForgeRemoteRequest } from "../src/index";
import { isRovoAgentConnectorRequest } from "../src/rovo";
import {
  TEST_APP_ID,
  generateTestKeyPair,
  signTestJwt,
} from "./jwt-test-helpers";

describe("RS256-authenticated message/send contract", () => {
  it("accepts a valid FIT and an A2A 1.0 message/send request", async () => {
    const keyPair = await generateTestKeyPair("forge-rs256-key");
    const token = await signTestJwt(
      keyPair,
      { sub: "user-1", app: { id: TEST_APP_ID } },
      {
        audience: TEST_APP_ID,
        issuer: "forge/invocation-token",
      },
    );

    const authentication = await validateForgeRemoteRequest({
      headers: { authorization: `Bearer ${token}` },
      audience: TEST_APP_ID,
      jwks: keyPair.jwks,
    });

    expect(authentication.isOk()).toBe(true);
    expect(
      isRovoAgentConnectorRequest({
        jsonrpc: "2.0",
        id: "request-1",
        method: "message/send",
        params: { message: { messageId: "message-1", parts: [] } },
      }),
    ).toBe(true);
  });
});
