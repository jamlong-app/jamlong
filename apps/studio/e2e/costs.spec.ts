import { readFileSync } from "node:fs";
import { parseCsv } from "@jamlong/document";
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
const open = async (page: Page, name: string) => {
  const [model, layout] = [read(name, "model"), read(name, "layout")];
  await page.goto(`/${toHash({ model, layout })}`);
  await expect(page.getByTestId("status")).toHaveText("Ready");
};
const press = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true }).click();
const run = async (page: Page) => {
  await press(page, "Fast-forward");
  await expect(page.getByTestId("status")).toHaveText(/^Finished/);
};
const openCosts = async (page: Page, tab?: string) => {
  await page.keyboard.press("2");
  await page
    .getByRole("navigation", { name: "Definitions" })
    .getByRole("button", { name: "Costs" })
    .click();
  if (tab) await press(page, tab);
};
const details = (page: Page) =>
  page.getByRole("complementary", { name: "Details" });
const panel = (page: Page) =>
  page.getByRole("region", { name: "Results, output and runs" });
const line = (page: Page, name: string) =>
  page.getByRole("row").filter({ hasText: name });
const cell = (page: Page, name: string, at: number) =>
  line(page, name).getByRole("gridcell").nth(at);
/** Types in a field of Details and leaves it. */
const type = async (page: Page, label: string, value: string) => {
  const field = details(page).getByLabel(label, { exact: true });
  await field.fill(value);
  await field.blur();
};

test("a model without costs gets one, in its own currency", async ({
  page,
}) => {
  await open(page, "single-server");
  // Nothing about money in Results as long as nothing costs any.
  await run(page);
  await expect(
    panel(page).getByRole("button", { name: "Costs", exact: true }),
  ).toBeHidden();
  await openCosts(page, "Currencies");
  await press(page, "Add a currency");
  await page.getByRole("button", { name: /^THB/ }).click();
  await expect(details(page).getByLabel("Sign")).toHaveValue("฿");
  await press(page, "Workspace");
  await page.locator(".plate").filter({ hasText: "Packing" }).click();
  // One packer for the whole day of eight hours. No new run is needed.
  await type(page, "Cost per hour", "90");
  await panel(page).getByRole("button", { name: "Costs", exact: true }).click();
  await expect(panel(page)).toContainText("Total cost");
  await expect(panel(page).locator(".totals")).toContainText("฿720");
  await panel(page).getByRole("button", { name: "Runs", exact: true }).click();
  await expect(panel(page).getByRole("row")).toHaveCount(2);
  await expect(panel(page)).toContainText("Cost per entity");
});

test("every report finds something and has a table", async ({ page }) => {
  await open(page, "order-costs");
  await openCosts(page, "Reports");
  await run(page);
  const report = page.getByRole("region", { name: "Costs" }).locator("h3");
  const title = page.locator(".report h3");
  await expect(report.or(title).first()).toContainText("%");
  for (const [name, finds, row] of [
    ["Breakdown", /largest part is cost per entity/, "Courier"],
    ["Pareto", /objects make up/, "Picking"],
    ["Cost to serve", /^One Rush entity costs €1/, "Idle time"],
    ["Capacity", /of the hourly cost is paid for idle time/, "Packing"],
    ["Over time", /^It grows fastest from/, "09:00 to 10:00"],
    ["Budget", /below the budget/, "Cold shelf"],
  ] as const) {
    await press(page, name);
    await expect(title).toHaveText(finds);
    await expect(line(page, row).first()).toBeVisible();
  }
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    press(page, "Save as CSV"),
  ]);
  const rows = parseCsv(readFileSync(await file.path(), "utf8"));
  expect(rows.find(([name]) => name === "Picking")?.slice(1, 3)).toEqual([
    ...["300", "288"],
  ]);
});

test("another currency shows other numbers and changes nothing", async ({
  page,
}) => {
  await open(page, "order-costs");
  await run(page);
  await openCosts(page);
  await expect(cell(page, "Picking", 6)).toHaveText("€288");
  await press(page, "Show amounts in: EUR");
  await page.getByRole("button", { name: /^USD/ }).click();
  await expect(cell(page, "Picking", 6)).toHaveText("$320");
  // A better rate for the dollar, without a new run.
  await press(page, "Currencies");
  const worth = page.getByLabel("Worth of 1 USD").first();
  await worth.fill("0.8");
  await worth.blur();
  await press(page, "Amounts");
  await expect(cell(page, "Picking", 6)).toHaveText("$360");
  await expect(page.getByTestId("status")).toHaveText(/^Finished/);
});

test("two runs are compared", async ({ page }) => {
  await open(page, "order-costs");
  await run(page);
  await page.locator(".plate").filter({ hasText: "Packing" }).click();
  await type(page, "Capacity", "1");
  await run(page);
  await openCosts(page, "Reports");
  await press(page, "Compare runs");
  await expect(page.locator(".report h3")).toHaveText(
    /^Scenario 2 costs €.* than Scenario 1, and €.* more for each completed entity\.$/,
  );
  await expect(cell(page, "Cold shelf", 3)).toHaveText(/^\+€/);
  await expect(cell(page, "Picking", 3)).toHaveText("€0");
});

test("statistics and tests measure money", async ({ page }) => {
  await open(page, "order-costs");
  await run(page);
  await page.keyboard.press("2");
  await page
    .getByRole("navigation", { name: "Definitions" })
    .getByRole("button", { name: "Statistics" })
    .click();
  const each = line(page, "Cost per entity").first();
  await expect(each).toContainText("€");
  await each.click();
  await type(page, "Target", "$10");
  await expect(details(page).getByLabel("Target", { exact: true })).toHaveValue(
    "€9",
  );
});
