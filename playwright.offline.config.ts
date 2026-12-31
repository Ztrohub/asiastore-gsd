import { defineConfig, devices } from "@playwright/test";

// Runs against the production build, because the service worker is off in development.
// The tests start and stop the server themselves to get a real outage.
export default defineConfig({
  testDir: "./tests/e2e-offline",
  timeout: 90_000,
  expect: { timeout: 15_000 },
  workers: 1,
  reporter: "list",
  use: { ...devices["Desktop Chrome"], baseURL: "http://localhost:4174" },
});
