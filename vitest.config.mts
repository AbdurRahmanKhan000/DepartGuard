import path from "node:path";
import { defineConfig } from "vitest/config";

const alias = { "@": path.resolve(import.meta.dirname, "src") };

export default defineConfig({
  resolve: { alias },
  test: {
    globalSetup: ["tests/support/globalSetup.ts"],
    // Each component file builds its own database in memory. On a small machine too many files starting
    // together made the set-up of some of them pass its time limit (defect D-19), so at most 3 run at a time.
    maxWorkers: 3,
    projects: [
      { resolve: { alias }, test: { name: "unit", include: ["tests/unit/**/*.test.ts"], environment: "node", testTimeout: 30_000 } },
      { resolve: { alias }, test: { name: "component", include: ["tests/component/**/*.test.ts"], environment: "node", testTimeout: 180_000, hookTimeout: 180_000 } },
      { resolve: { alias }, test: { name: "nfr", include: ["tests/nfr/**/*.test.ts"], environment: "node", testTimeout: 900_000, hookTimeout: 900_000, fileParallelism: false } },
    ],
  },
});
