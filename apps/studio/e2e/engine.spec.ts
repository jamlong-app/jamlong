import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

const [golden = ""] = readFileSync(
  new URL("../../../crates/sim-core/goldens/determinism.txt", import.meta.url),
  "utf8",
).split("\n");

test("the engine loads in a worker and matches the golden hash", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Help" }).click();
  await page.getByRole("menuitem", { name: "About Jamlong" }).click();
  await expect(page.getByRole("dialog")).toContainText(golden);
});
