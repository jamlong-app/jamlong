import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

const golden = readFileSync(
  new URL("../../../crates/sim-core/goldens/self_check.txt", import.meta.url),
  "utf8",
).trim();

test("the engine loads in a worker and matches the golden hash", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByRole("status")).toContainText(golden);
});
