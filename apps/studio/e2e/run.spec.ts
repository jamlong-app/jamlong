import { expect, type Page, test } from "@playwright/test";

const errors: string[] = [];
test.beforeEach(async ({ page }) => {
  errors.length = 0;
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Open starter model" }).click();
});
test.afterEach(() => expect(errors).toEqual([]));

const status = (page: Page) => page.getByTestId("status");
const panel = (page: Page) =>
  page.getByRole("region", { name: "Results, output and runs" });
const tab = (page: Page, name: string) =>
  panel(page).getByRole("button", { name, exact: true }).click();
const forward = async (page: Page) => {
  await page.getByRole("button", { name: "Fast-forward" }).click();
  await expect(status(page)).toContainText("Finished");
};
const rows = (page: Page) => panel(page).locator("tbody tr");
const time = (page: Page) =>
  page.getByRole("slider", { name: "Simulation time" });

test("runs are listed, compared, renamed and replayed", async ({ page }) => {
  await forward(page);
  await expect(panel(page)).toContainText("One simulated run, not a forecast.");
  const finished = panel(page).locator("dl div").last();
  const before = await finished.textContent();
  await expect(panel(page).getByRole("img")).toHaveAccessibleName(
    /Orders on the floor/,
  );

  // The same model again is the same scenario, with another ID.
  await forward(page);
  await tab(page, "Runs");
  await expect(rows(page)).toHaveCount(2);
  await expect(rows(page).first()).toContainText("Nothing");
  await expect(rows(page).last()).toContainText("First run");
  await expect(rows(page).filter({ hasText: "Scenario 1" })).toHaveCount(2);

  await page.locator(".plate").filter({ hasText: "Packing" }).click();
  await page.getByLabel("Workers", { exact: true }).fill("2");
  await page.getByLabel("Workers", { exact: true }).press("Enter");
  await expect(page.getByTestId("scenario")).toContainText("not run yet");
  await forward(page);
  await expect(rows(page).first()).toContainText("Packing, workers 1 → 2");
  await panel(page).getByRole("button", { name: "Rename" }).click();
  await page.getByLabel("Scenario name").fill("Two packers");
  await page.getByLabel("Scenario name").press("Enter");
  await expect(page.getByTestId("scenario")).toContainText("Two packers");

  // Replay brings the first model back, and undo returns to the last one.
  const id = await rows(page).last().locator("td").nth(1).textContent();
  await rows(page).last().click();
  await panel(page).getByRole("button", { name: "Replay" }).click();
  await expect(status(page)).toHaveText("Running");
  await expect(page.getByTestId("scenario")).toContainText(id ?? "");
  await expect(page.getByLabel("Workers", { exact: true })).toHaveValue("1");
  await page.getByRole("button", { name: "Fast-forward" }).click();
  await expect(status(page)).toContainText("Finished");
  await expect(rows(page)).toHaveCount(3);
  await tab(page, "Results");
  await expect(finished).toHaveText(before ?? "");
  await page.locator("body").press("Control+z");
  await expect(page.getByLabel("Workers", { exact: true })).toHaveValue("2");
});

test("the output is searched, and leads back to its moment", async ({
  page,
}) => {
  await forward(page);
  await tab(page, "Output");
  const lines = panel(page).getByRole("log").getByRole("button");
  await expect(lines.first()).toBeVisible();
  await panel(page).getByLabel("Search the output").fill("order 7 takes");
  await expect(lines).toHaveCount(1);
  await expect(lines).toContainText("Calculation");
  await expect(lines).toContainText("Packing");
  const clock = (await lines.textContent())?.slice(0, 12) ?? "";
  await lines.click();
  await expect(status(page)).toHaveText("Paused");
  await expect(page.locator(".clock")).toHaveValue(clock);
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue("Packing");
  await panel(page).getByRole("button", { name: "Calculations" }).click();
  await expect(lines).toHaveCount(0);
});

test("the timeline goes back, and orders move on the floor", async ({
  page,
}) => {
  await forward(page);
  await time(page).focus();
  await page.keyboard.press("Home");
  await expect(status(page)).toHaveText("Paused");
  await expect(page.locator(".clock")).toHaveValue("08:00:00.000");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.waitForTimeout(500);
  await time(page).fill("7200");
  await expect(status(page)).toHaveText("Running");
  const picture = () => page.locator("canvas").first().screenshot();
  const first = await picture();
  await expect
    .poll(async () => first.equals(await picture()), { timeout: 15_000 })
    .toBe(false);
});

test("opens and runs without a network", async ({ page, context }) => {
  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator(".plate").first()).toBeVisible();
  await expect(page.locator("canvas").first()).toBeVisible();
  await forward(page);
  const licences = await page.evaluate(async () =>
    (await fetch("./licences.txt")).text(),
  );
  expect(licences).toContain("Luau (MIT)");
  expect(licences).toContain("wasi-libc");
});
