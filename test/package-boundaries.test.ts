import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const packageJson = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf-8"),
);

describe("package export map", () => {
  it("does not expose a public ./verify subpath", () => {
    expect(Object.keys(packageJson.exports)).not.toContain("./verify");
  });

  it("exposes logging only through its dedicated subpath", () => {
    expect(Object.keys(packageJson.exports)).toContain("./logging");
  });
});
