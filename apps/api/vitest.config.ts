import { defineConfig } from "vitest/config";
export default defineConfig({ test: { globalSetup: "./tests/global.ts", include: ["tests/**/*.test.ts"], env: { NODE_ENV: "test" }, testTimeout: 20000, hookTimeout: 60000, maxWorkers: 4 } });
