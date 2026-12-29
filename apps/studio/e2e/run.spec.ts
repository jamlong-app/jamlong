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
    /Entities in the system/,
  );

  // The same model again is the same scenario, with another ID.
  await forward(page);
  await tab(page, "Runs");
  await expect(rows(page)).toHaveCount(2);
  await expect(rows(page).first()).toContainText("Nothing");
  await expect(rows(page).last()).toContainText("First run");
  await expect(rows(page).filter({ hasText: "Scenario 1" })).toHaveCount(2);

  await page.locator(".plate").filter({ hasText: "Packing" }).click();
  await page.getByLabel("Capacity", { exact: true }).fill("2");
  await page.getByLabel("Capacity", { exact: true }).press("Enter");
  await expect(page.getByTestId("scenario")).toContainText("not run yet");
  await forward(page);
  await expect(rows(page).first()).toContainText("Packing, capacity 1 → 2");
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
  await expect(page.getByLabel("Capacity", { exact: true })).toHaveValue("1");
  await page.getByRole("button", { name: "Fast-forward" }).click();
  await expect(status(page)).toContainText("Finished");
  await expect(rows(page)).toHaveCount(3);
  await tab(page, "Results");
  await expect(finished).toHaveText(before ?? "");
  await page.locator("body").press("Control+z");
  await expect(page.getByLabel("Capacity", { exact: true })).toHaveValue("2");
});

test("the output is searched, and leads back to its moment", async ({
  page,
}) => {
  await forward(page);
  await tab(page, "Output");
  const lines = panel(page).getByRole("log").getByRole("button");
  await expect(lines.first()).toBeVisible();
  await panel(page).getByLabel("Search the output").fill("entity 7 takes");
  await expect(lines).toHaveCount(1);
  await expect(lines).toContainText("Calculation");
  await expect(lines).toContainText("Packing");
  const clock = (await lines.textContent())?.slice(0, 12) ?? "";
  await lines.click();
  await expect(status(page)).toHaveText("Paused");
  await expect(page.locator(".clock")).toHaveValue(`05/01/2026 ${clock}`);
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
  await expect(page.locator(".clock")).toHaveValue("05/01/2026 08:00:00.000");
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

test("one button plays and pauses, and Restart begins again", async ({
  page,
}) => {
  const bar = page.locator(".run-controls");
  const press = (name: string) =>
    bar.getByRole("button", { name, exact: true }).click();
  const button = (name: string) =>
    bar.getByRole("button", { name, exact: true });
  await expect(button("Restart")).toBeDisabled();
  await expect(button("Stop")).toBeDisabled();
  await press("Run");
  await expect(status(page)).toHaveText("Running");
  await press("Pause");
  await expect(status(page)).toHaveText("Paused");
  await expect(button("Continue")).toBeVisible();
  await time(page).fill("7200");
  await expect(page.locator(".clock")).toHaveValue("05/01/2026 10:00:00.000");
  const id = await page.getByTestId("scenario").locator(".code").textContent();

  // The run that was given up stays in the list, and another one begins.
  await press("Restart");
  await expect(status(page)).toHaveText("Running");
  await expect(page.locator(".clock")).toHaveValue(/^05\/01\/2026 08:0/);
  await expect(page.getByTestId("scenario")).not.toContainText(id ?? "");
  await tab(page, "Runs");
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page)).toContainText(id ?? "");
  await expect(rows(page)).toContainText("Stopped at 10:00");

  // After the end, it is the same as Run.
  await forward(page);
  await press("Restart");
  await expect(status(page)).toHaveText("Running");
  await expect(rows(page)).toHaveCount(2);
});

test("a run of several days has its date everywhere", async ({ page }) => {
  const stop = page.getByLabel("Stop at");
  const start = page.getByLabel("Start at");
  const clock = page.locator(".clock");
  await expect(start).toHaveValue("05/01/2026 08:00");
  await stop.click();
  const calendar = page.getByRole("group", { name: "Stop", exact: true });
  const day = (name: string) =>
    page.locator(".calendar").getByRole("button", { name });
  await expect(calendar).toContainText("January 2026");
  await expect(day("04/01/2026")).toBeDisabled();
  await day("Fri 09/01/2026").click();
  await expect(calendar).toContainText("Runs for 4 days and 8 hours.");
  await expect(calendar).toContainText("Nights count too.");
  await expect(stop).toHaveValue("09/01/2026 16:00");

  // What was typed counts on a click outside.
  await calendar.getByLabel("Stop time").fill("17:30");
  await page.mouse.click(700, 300);
  await expect(calendar).toHaveCount(0);
  await expect(stop).toHaveValue("09/01/2026 17:30");

  // The stop moves along with the start.
  await start.click();
  await page.getByRole("button", { name: "Month after" }).click();
  await expect(page.locator(".calendar")).toContainText("February 2026");
  await day("Tue 03/02/2026").click();
  await start.press("Escape");
  await expect(page.locator(".calendar")).toHaveCount(0);
  await expect(start).toHaveValue("03/02/2026 08:00");
  await expect(stop).toHaveValue("07/02/2026 17:30");

  await clock.fill("5/2 9:15");
  await clock.press("Enter");
  await expect(clock).toHaveValue("05/02/2026 09:15:00.000");
  await clock.fill("8/2 9:00");
  await clock.press("Enter");
  await expect(
    page.getByText("Enter a time from 03/02/2026 08:00 to 07/02/2026 17:30"),
  ).toBeVisible();
  await clock.press("Escape");

  await forward(page);
  await expect(panel(page).locator(".day-names")).toHaveText("TueWedThuFriSat");
  await tab(page, "Output");
  const lines = panel(page).getByRole("log").getByRole("button");
  await expect(lines.first()).toContainText(/^07\/02\/2026 1\d:/);
  await tab(page, "Results");
  await tab(page, "Runs");

  // Typing works without the calendar.
  await stop.fill("3/2 18:00");
  await stop.press("Enter");
  await expect(stop).toHaveValue("03/02/2026 18:00");
  await expect(page.locator(".calendar")).toHaveCount(0);
  await forward(page);
  await expect(rows(page).first()).toContainText(
    "Stop time 07/02/2026 17:30 → 03/02/2026 18:00",
  );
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
