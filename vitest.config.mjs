import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/*.test.js"],
    setupFiles: ["./tests/setup.js"],
    server: {
      deps: {
        inline: ["vitest", "vite"],
      },
    },
  },
});