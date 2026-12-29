import { readFileSync } from "node:fs";
import { toHash } from "@jamlong/learn";
import { expect, type Page, test } from "@playwright/test";

const errors: string[] = [];
test.beforeEach(({ page }) => {
  errors.length = 0;
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
});
test.afterEach(() => expect(errors).toEqual([]));

const examples = new URL("../../../examples/", import.meta.url);
const read = (name: string, file: string) =>
  JSON.parse(readFileSync(new URL(`${name}/${file}.json`, examples), "utf8"));
const open = (page: Page, name: string, minutes?: number) => {
  const model = read(name, "model");
  // More orders, for runs that take a while.
  if (minutes) {
    model.blocks.orders.settings.every = `exponential(${minutes} min)`;
  }
  return page.goto(`/${toHash({ model, layout: read(name, "layout") })}`);
};
const sheet = (page: Page) => page.getByRole("dialog", { name: "Experiment" });
const button = (page: Page, name: string | RegExp) =>
  sheet(page).getByRole("button", { name, exact: true });
const status = (page: Page) => page.getByTestId("experiment-status");
const row = (page: Page, name: string) =>
  sheet(page)
    .getByRole("row")
    .filter({ has: page.getByRole("button", { name, exact: true }) });
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) {
    await page.screenshot({ path: `${process.env.SHOTS}/exp-${name}.png` });
  }
};
const pickSetting = async (page: Page, object: string, setting: string) => {
  await sheet(page).getByLabel("Object").selectOption({ label: object });
  await sheet(page)
    .getByLabel("Setting", { exact: true })
    .selectOption({ label: setting });
};

test("two ideas are compared with the model as it is", async ({ page }) => {
  await open(page, "single-server");
  await expect(page.locator(".plate").first()).toBeVisible();
  await page.keyboard.press("e");
  await shot(page, "empty");
  await button(page, "Add a scenario").click();
  await sheet(page).getByLabel("Name").fill("Two packers");
  await pickSetting(page, "Packing", "Capacity");
  await sheet(page).getByLabel("Capacity", { exact: true }).fill("2");
  await button(page, "As it is").click();
  await button(page, "Add a scenario").click();
  await sheet(page).getByLabel("Name").fill("A bit faster");
  await pickSetting(page, "Packing", "Processing time");
  await sheet(page)
    .getByLabel("Processing time", { exact: true })
    .fill("3.9 min");
  await shot(page, "ideas");
  await button(page, "Run experiment").click();
  await expect(status(page)).toHaveText("All 30 runs are done");
  await expect(row(page, "As it is")).toContainText(/min ± /);
  await expect(row(page, "Two packers")).toContainText(
    /−.* min.*Less, and not by chance/,
  );
  await expect(row(page, "A bit faster")).toContainText("−");
  await row(page, "Two packers").click();
  await shot(page, "results");
  await sheet(page)
    .getByLabel("What to compare")
    .selectOption({ label: "Packing: utilisation" });
  await expect(row(page, "Two packers")).toContainText(/\d%/);

  // Only runs that are missing are made.
  await sheet(page).getByLabel("Replications").fill("12");
  await expect(status(page)).toHaveText(
    "30 of 36 runs are done. The others are missing",
  );
  await button(page, "Run the others").click();
  await expect(status(page)).toHaveText("All 36 runs are done");

  // Scenarios are saved with the model, and can be undone.
  await page.keyboard.press("Escape");
  await expect(sheet(page)).toHaveCount(0);
  await page.waitForTimeout(500);
  await page.reload();
  await expect(page.locator(".plate").first()).toBeVisible();
  await page.keyboard.press("e");
  await expect(row(page, "Two packers")).toContainText("2");
  await button(page, "Two packers").click();
  await button(page, "Delete scenario").click();
  await expect(row(page, "Two packers")).toHaveCount(0);
  await button(page, "Close").click();
  await page.keyboard.press("Control+z");
  await page.keyboard.press("e");
  await expect(row(page, "Two packers")).toHaveCount(1);
});

test("a range, a warm-up, cancel and go on", async ({ page }) => {
  await open(page, "single-server", 0.05);
  await expect(page.locator(".plate").first()).toBeVisible();
  await page.keyboard.press("e");
  await pickSetting(page, "Packing", "Processing time");
  await sheet(page).getByLabel("From (min)").fill("2");
  await sheet(page).getByLabel("To (min)").fill("4");
  await button(page, "Add these scenarios").click();
  await expect(sheet(page).getByRole("row")).toHaveCount(7);
  await expect(row(page, "Packing, processing time 2.5 min")).toBeVisible();
  await sheet(page).getByLabel("Replications").fill("1000");
  await button(page, "Run experiment").click();
  await expect(status(page)).toHaveText(/^[1-9]\d* of 5000 runs$/);
  await button(page, "Cancel").click();
  await expect(status(page)).toHaveText(/of 5000 runs are done/);
  await sheet(page).getByLabel("Replications").fill("100");
  if (await button(page, "Run the others").isVisible()) {
    await button(page, "Run the others").click();
  }
  await expect(status(page)).toHaveText("All 500 runs are done");
  await shot(page, "range");
  await sheet(page).getByLabel("Warm-up period").fill("3 metres");
  await expect(sheet(page).getByRole("alert")).toContainText("A time such as");
  await sheet(page).getByLabel("Warm-up period").fill("1 h");
  await expect(status(page)).toHaveText("Not run yet");
  await button(page, "Run experiment").click();
  await expect(status(page)).toHaveText("All 500 runs are done");
  await sheet(page).getByLabel("Warm-up period").fill("9 h");
  await button(page, "Run experiment").click();
  await expect(sheet(page)).toContainText("as long as the whole run");
});

test("what came out is kept as a test, and a change breaks it", async ({
  page,
}) => {
  await open(page, "single-server");
  await expect(page.locator(".plate").first()).toBeVisible();
  await page.keyboard.press("e");
  await button(page, "Run experiment").click();
  await expect(status(page)).toHaveText("All 10 runs are done");
  const tests = sheet(page).getByRole("region", { name: "Tests" });
  await button(page, /^Keep as a test: As it is/).click();
  await expect(tests).toContainText("✓ As expected");
  await shot(page, "tests");
  await tests.getByLabel("Average time in system, to").fill("2 min");
  await expect(tests).toContainText("✕ Not as expected");
  await tests.getByLabel("Average time in system, to").fill("soon");
  await expect(tests).toContainText("A time such as 12 min, or nothing");
  await tests.getByLabel("Average time in system, to").fill("");
  await expect(tests).toContainText("✓ As expected");
  await tests.getByRole("button", { name: /^Delete the test/ }).click();
  await expect(tests).not.toContainText("As expected");
});
