import { defineConfig } from "vitest/config";
import { resolve } from "node:path";

export default defineConfig({
  test: {
    environment: "node",
    globals: false,
    setupFiles: ["./tests/helpers/setup.ts"],
    // Integration tests share one Postgres database, so they must not run in
    // parallel — two suites truncating each other's rows mid-test produces
    // failures that look random and waste hours.
    fileParallelism: false,
    hookTimeout: 60_000,
    testTimeout: 30_000,
    include: ["tests/**/*.test.ts"],
    reporters: ["default"],
    coverage: {
      provider: "v8",
      // Only the code these tests are actually meant to cover. Controllers and
      // routes are exercised through HTTP tests; config and generated types
      // would inflate the number without telling anyone anything.
      include: ["src/lib/**", "src/shared/**", "src/modules/**"],
      exclude: ["src/modules/ai/**", "**/*.d.ts"],
      reporter: ["text-summary", "html"],
    },
  },
  resolve: {
    alias: { "@": resolve(__dirname, "./src") },
  },
});
