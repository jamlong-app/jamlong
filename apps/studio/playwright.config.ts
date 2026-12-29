import { defineConfig, devices } from "@playwright/test";

const url = "http://localhost:4173";

export default defineConfig({
  testDir: "e2e",
  forbidOnly: !!process.env.CI,
  // Tests click where things are, so nothing moves on its own. `view.spec.ts` is
  // about how things move, and turns this off.
  use: { baseURL: url, contextOptions: { reducedMotion: "reduce" } },
  projects: [{ name: "chromium", use: devices["Desktop Chrome"] }],
  webServer: {
    command: "pnpm preview --port 4173 --strictPort",
    url,
    reuseExistingServer: false,
  },
});
