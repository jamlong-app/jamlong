import { defineConfig } from "vitest/config";

export default defineConfig({
  test: { include: ["{scripts,apps,packages}/**/*.test.{mjs,ts,tsx}"] },
});
