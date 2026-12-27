import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/integration/**/*.test.js"],
    setupFiles: ["./tests/integration/setup.js"],
    fileParallelism: false,
    testTimeout: 30000,
    hookTimeout: 30000,
    server: {
      deps: {
        inline: ["vitest", "vite"],
      },
    },
  },
});
