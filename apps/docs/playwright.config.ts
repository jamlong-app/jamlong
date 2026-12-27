import { defineConfig, devices } from "@playwright/test";

const url = "http://localhost:4174";

export default defineConfig({
  testDir: "e2e",
  forbidOnly: !!process.env.CI,
  use: { baseURL: url },
  projects: [{ name: "chromium", use: devices["Desktop Chrome"] }],
  webServer: {
    command: "node e2e/serve.mjs 4174",
    url,
    reuseExistingServer: false,
  },
});
