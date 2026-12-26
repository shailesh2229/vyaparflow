import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "e2e", outputDir: ".data/e2e", fullyParallel: true, workers: process.env.CI ? 2 : 3, retries: process.env.CI ? 1 : 0, forbidOnly: !!process.env.CI,
  timeout: 45_000, expect: { timeout: 10_000 },
  reporter: process.env.CI ? [["github"], ["html", { open: "never", outputFolder: ".data/e2e-report" }]] : "list",
  use: { baseURL: "http://localhost:3187", trace: "retain-on-failure", screenshot: "only-on-failure", locale: "en-IN", timezoneId: "Asia/Kolkata" },
  projects: [
    { name: "computer", use: { ...devices["Desktop Chrome"], viewport: { width: 1360, height: 860 } }, testIgnore: /phone/ },
    { name: "phone", use: { ...devices["Pixel 7"] }, testMatch: /phone|a11y/ },
  ],
  webServer: { command: "node e2e/serve.mjs", url: "http://localhost:3187/api/v1/health", timeout: 240_000, reuseExistingServer: !process.env.CI, stdout: "ignore", stderr: "pipe", gracefulShutdown: { signal: "SIGTERM", timeout: 10_000 } },
});
