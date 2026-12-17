import { defineConfig } from "tsdown";

export default defineConfig({
  entry: {
    index: "./src/index.ts",
    jwt: "./src/jwt.ts",
    context: "./src/context.ts",
    invocation: "./src/invocation.ts",
    health: "./src/health.ts",
    a2a: "./src/a2a/index.ts",
    logging: "./src/logging.ts",
    rovo: "./src/rovo.ts",
    express: "./src/express.ts",
    fastify: "./src/fastify.ts",
  },
  format: ["esm", "cjs"],
  sourcemap: true,
  target: "node22",
});
