import { defineConfig, devices } from "@playwright/test";

// The page as it is in the whole website, next to the studio and the documentation.
const url = "http://localhost:4175";

export default defineConfig({
  testDir: "e2e",
  forbidOnly: !!process.env.CI,
  use: { baseURL: url },
  projects: [{ name: "chromium", use: devices["Desktop Chrome"] }],
  webServer: {
    command: "node ../docs/e2e/serve.mjs 4175",
    url,
    reuseExistingServer: false,
  },
});
