import { defineConfig } from "vitest/config";
import { resolve } from "node:path";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    // Installs a localStorage shim before any module is imported — see setup.ts.
    setupFiles: ["./tests/setup.ts"],
  },
  resolve: { alias: { "@": resolve(__dirname, "./src") } },
});
