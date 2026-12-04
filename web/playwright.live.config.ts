import { defineConfig, devices } from "@playwright/test";

const baseURL = process.env.VIGIL_E2E_BASE_URL;

if (!baseURL) {
  throw new Error(
    "VIGIL_E2E_BASE_URL is required. Run `npm run test:e2e:live` instead of calling Playwright directly.",
  );
}

export default defineConfig({
  testDir: "./e2e/live",
  testMatch: "**/*.live.spec.ts",
  fullyParallel: false,
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  outputDir: process.env.VIGIL_E2E_ARTIFACTS_DIR ?? "test-results/live",
  reporter: [["list"]],
  use: {
    baseURL,
    colorScheme: "dark",
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
    video: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
