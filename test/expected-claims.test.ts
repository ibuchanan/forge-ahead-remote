import { describe, expect, it } from "vitest";
import { selectExpectedForgeInvocationClaims } from "../src/expected-claims";

function expectSelectedClaims(
  input: Parameters<typeof selectExpectedForgeInvocationClaims>[0],
  expected: { audience: string; issuer: string },
): void {
  const result = selectExpectedForgeInvocationClaims(input);

  expect(result.isOk()).toBe(true);
  expect(result._unsafeUnwrap()).toEqual(expected);
}

describe("selectExpectedForgeInvocationClaims", () => {
  it("prefers an explicit audience over derived audience and decoded FIT app.id", () => {
    expectSelectedClaims(
      {
        audience:
          "ari:cloud:ecosystem::app/70e84df8-f694-4d54-9621-7862fe3af739",
        deriveAudience: () =>
          "ari:cloud:ecosystem::app/9fb06b57-3a4b-421f-9a7a-7ac4fc2c54bb",
        unverifiedPayload: { app: { id: "app-id-audience" } },
      },
      {
        audience:
          "ari:cloud:ecosystem::app/70e84df8-f694-4d54-9621-7862fe3af739",
        issuer: "forge/invocation-token",
      },
    );
  });

  it("prefers a derived audience over decoded FIT app.id", () => {
    expectSelectedClaims(
      {
        deriveAudience: () =>
          "ari:cloud:ecosystem::app/9fb06b57-3a4b-421f-9a7a-7ac4fc2c54bb",
        unverifiedPayload: { app: { id: "app-id-audience" } },
      },
      {
        audience:
          "ari:cloud:ecosystem::app/9fb06b57-3a4b-421f-9a7a-7ac4fc2c54bb",
        issuer: "forge/invocation-token",
      },
    );
  });

  it("passes the unverified FIT payload to the derive hook", () => {
    const unverifiedPayload = { app: { id: "app-id-audience" }, sub: "user-1" };
    let receivedPayload: unknown;

    expectSelectedClaims(
      {
        deriveAudience: (payload) => {
          receivedPayload = payload;
          return "ari:cloud:ecosystem::app/9fb06b57-3a4b-421f-9a7a-7ac4fc2c54bb";
        },
        unverifiedPayload,
      },
      {
        audience:
          "ari:cloud:ecosystem::app/9fb06b57-3a4b-421f-9a7a-7ac4fc2c54bb",
        issuer: "forge/invocation-token",
      },
    );

    expect(receivedPayload).toBe(unverifiedPayload);
  });

  it.each([
    {},
    { app: null },
    { app: "app-id-audience" },
    { app: {} },
    { app: { id: 123 } },
  ])(
    "returns a missing-audience problem for payload %o",
    (unverifiedPayload) => {
      const result = selectExpectedForgeInvocationClaims({ unverifiedPayload });

      expect(result.isErr()).toBe(true);
      const failure = result._unsafeUnwrapErr();
      expect(failure.kind).toBe("missing-expected-audience");
      expect(failure.problem).toEqual(
        expect.objectContaining({
          status: 401,
          detail: "Unable to determine the expected audience",
        }),
      );
    },
  );
});
