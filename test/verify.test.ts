import { describe, expect, it } from "vitest";
import {
  ATLASSIAN_FORGE_JWKS_URL,
  createJwksKeyStore,
  verifyAndParseJwt,
  verifyJwt,
} from "../src/index";
import {
  generateTestKeyPair,
  signTestJwt,
  OTHER_TEST_APP_ID,
  tamperSignature,
  TEST_APP_ID,
} from "./jwt-test-helpers";

describe("ATLASSIAN_FORGE_JWKS_URL", () => {
  it("is exposed from the root entrypoint", () => {
    expect(ATLASSIAN_FORGE_JWKS_URL).toBe(
      "https://forge.cdn.prod.atlassian-dev.net/.well-known/jwks.json",
    );
  });
});

describe("createJwksKeyStore", () => {
  it("requires HTTPS unless local HTTP is explicitly enabled", () => {
    const jwksUrl = new URL("http://localhost/jwks.json");
    expect(() => createJwksKeyStore({ jwksUrl })).toThrow(/HTTPS/);
    expect(
      typeof createJwksKeyStore({ jwksUrl, allowInsecureJwksUrl: true }),
    ).toBe("function");
    expect(() =>
      createJwksKeyStore({
        jwksUrl: "file:///jwks.json",
        allowInsecureJwksUrl: true,
      }),
    ).toThrow(/HTTPS/);
  });
  it("returns a callable key getter using the default Atlassian JWKS URL", () => {
    const jwks = createJwksKeyStore();

    expect(typeof jwks).toBe("function");
  });

  it("accepts an injected jwksUrl and still returns a callable key getter", () => {
    const jwks = createJwksKeyStore({
      jwksUrl: "https://example.test/.well-known/jwks.json",
    });

    expect(typeof jwks).toBe("function");
  });
});

describe("verifyJwt", () => {
  it.each([
    "",
    " ari:cloud:ecosystem::app/70e84df8-f694-4d54-9621-7862fe3af739",
    "ari:cloud:ecosystem::app/70e84df8-f694-4d54-9621-7862fe3af739\n",
    "ari:cloud:ecosystem::installation/70e84df8-f694-4d54-9621-7862fe3af739",
    "ari:cloud:ecosystem::app/123",
  ])(
    "rejects malformed configured audience %j before parsing the token",
    async (audience) => {
      await expect(verifyJwt({ token: "", audience })).rejects.toThrow(
        /app ID/,
      );
    },
  );
  it.each(["exp", "iat", "nbf", "jti"])(
    "rejects a signed token missing %s",
    async (claim) => {
      const keyPair = await generateTestKeyPair("test-kid");
      const token = await signTestJwt(
        keyPair,
        { [claim]: undefined },
        { audience: TEST_APP_ID },
      );

      await expect(
        verifyJwt({ token, audience: TEST_APP_ID, jwks: keyPair.jwks }),
      ).rejects.toMatchObject({ claim, reason: "missing" });
    },
  );

  it("verifies a locally signed token with an injected key store", async () => {
    const keyPair = await generateTestKeyPair("test-kid");
    const token = await signTestJwt(
      keyPair,
      { sub: "user-1" },
      { audience: TEST_APP_ID },
    );

    const result = await verifyJwt({
      token,
      audience: TEST_APP_ID,
      jwks: keyPair.jwks,
    });

    expect(result.payload.sub).toBe("user-1");
  });

  it("rejects a token signed for a different audience", async () => {
    const keyPair = await generateTestKeyPair("test-kid");
    const token = await signTestJwt(
      keyPair,
      { sub: "user-1" },
      { audience: TEST_APP_ID },
    );

    await expect(
      verifyJwt({ token, audience: OTHER_TEST_APP_ID, jwks: keyPair.jwks }),
    ).rejects.toThrow();
  });

  it("rejects a token signed by a key not in the key store", async () => {
    const signingKeyPair = await generateTestKeyPair("signing-kid");
    const untrustedStoreKeyPair = await generateTestKeyPair("signing-kid");
    const token = await signTestJwt(
      signingKeyPair,
      { sub: "user-1" },
      { audience: TEST_APP_ID },
    );

    await expect(
      verifyJwt({
        token,
        audience: TEST_APP_ID,
        jwks: untrustedStoreKeyPair.jwks,
      }),
    ).rejects.toThrow();
  });

  it.each([undefined, "unexpected-issuer"])(
    "enforces the Forge issuer even with a legacy override (%s)",
    async (issuer) => {
      const keyPair = await generateTestKeyPair("test-kid");
      const token = await signTestJwt(
        keyPair,
        { sub: "user-1" },
        { audience: TEST_APP_ID, issuer },
      );
      const options = {
        token,
        audience: TEST_APP_ID,
        jwks: keyPair.jwks,
        issuer,
      };
      await expect(verifyJwt(options)).rejects.toMatchObject({ claim: "iss" });
    },
  );

  it("rejects a token with a tampered signature", async () => {
    const keyPair = await generateTestKeyPair("test-kid");
    const token = await signTestJwt(
      keyPair,
      { sub: "user-1" },
      { audience: TEST_APP_ID },
    );
    const tamperedToken = tamperSignature(token);

    await expect(
      verifyJwt({
        token: tamperedToken,
        audience: TEST_APP_ID,
        jwks: keyPair.jwks,
      }),
    ).rejects.toThrow();
  });

  it("prefers an injected jwks store over jwksUrl when both are supplied", async () => {
    const keyPair = await generateTestKeyPair("test-kid");
    const token = await signTestJwt(
      keyPair,
      { sub: "user-1" },
      { audience: TEST_APP_ID },
    );

    const result = await verifyJwt({
      token,
      audience: TEST_APP_ID,
      jwks: keyPair.jwks,
      jwksUrl: "https://example.test/unused-jwks.json",
    });

    expect(result.payload.sub).toBe("user-1");
  });
});

describe("verifyAndParseJwt", () => {
  it("returns only the verified payload", async () => {
    const keyPair = await generateTestKeyPair("test-kid");
    const token = await signTestJwt(
      keyPair,
      { sub: "user-1" },
      { audience: TEST_APP_ID },
    );

    const payload = await verifyAndParseJwt({
      token,
      audience: TEST_APP_ID,
      jwks: keyPair.jwks,
    });

    expect(payload).toEqual(
      expect.objectContaining({ sub: "user-1", aud: TEST_APP_ID }),
    );
  });

  it("rejects when verifyJwt rejects", async () => {
    const keyPair = await generateTestKeyPair("test-kid");
    const token = await signTestJwt(
      keyPair,
      { sub: "user-1" },
      { audience: TEST_APP_ID },
    );

    await expect(
      verifyAndParseJwt({
        token,
        audience: OTHER_TEST_APP_ID,
        jwks: keyPair.jwks,
      }),
    ).rejects.toThrow();
  });
});
