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
const open = async (page: Page, name: string) => {
  const [model, layout] = [read(name, "model"), read(name, "layout")];
  await page.goto(`/${toHash({ model, layout })}`);
  await expect(page.getByTestId("status")).toHaveText("Ready");
};
const listOf = (page: Page, name: string) =>
  page
    .getByRole("navigation", { name: "Definitions" })
    .getByRole("button", { name });
const details = (page: Page) =>
  page.getByRole("complementary", { name: "Details" });
const line = (page: Page, name: string) => page.getByRole("row", { name });
/** Types in a field and leaves it. */
async function type(page: Page, label: string, value: string) {
  const field = details(page).getByLabel(label, { exact: true });
  await field.fill(value);
  await field.blur();
}
const inTree = (page: Page, name: string) =>
  page
    .getByRole("navigation", { name: "Databases" })
    .getByRole("treeitem")
    .filter({ hasText: name })
    .getByRole("button")
    .last();

test("keys go to the three tabs, and the floor stays as it was", async ({
  page,
}) => {
  await open(page, "order-list");
  const floor = page.locator(".plate").filter({ hasText: "Picking" });
  await floor.click();
  await page.keyboard.press("2");
  await expect(listOf(page, "Attributes")).toBeVisible();
  await expect(floor).toBeHidden();
  await page.keyboard.press("3");
  await expect(inTree(page, "products")).toBeVisible();
  await page.keyboard.press("1");
  await expect(floor).toBeVisible();
  await expect(details(page).getByLabel("Name")).toHaveValue("Picking");
});

test("statistics count during a run and after it", async ({ page }) => {
  await open(page, "order-list");
  await page.keyboard.press("2");
  await listOf(page, "Statistics").click();
  const finish = line(page, "Time to finish").first();
  const average = finish.getByRole("gridcell").nth(5);
  await expect(average).toHaveText("–");
  // An order needs some minutes, so it shows after a while.
  await page.getByRole("button", { name: "Fast-forward" }).click();
  await expect(average).toHaveText("22.6 min");
  await expect(line(page, "Packers busy")).toContainText("48%");

  // What logic counts stands below, and leads to the logic.
  const counted = line(page, "Cartons fetched").first();
  await expect(counted).toContainText("Counted in logic");
  await counted.click();
  await details(page).getByRole("button", { name: "Open the logic" }).click();
  await expect(page.getByRole("dialog")).toContainText("Table 1");
});

test("a new statistic measures between two places", async ({ page }) => {
  await open(page, "order-list");
  await page.keyboard.press("2");
  await listOf(page, "Statistics").click();
  await page.getByRole("button", { name: "Add a statistic" }).click();
  await type(page, "Name", "Pick and pack");
  const panel = details(page);
  await panel.getByLabel("Measures").selectOption("Time between two points");
  await expect(line(page, "Pick and pack")).toContainText("Choose From and To");
  await panel.getByLabel("From").selectOption("Picking");
  await panel.getByLabel("To", { exact: true }).selectOption("Dock");
  await type(page, "Target", "20 min");
  await expect(line(page, "Pick and pack")).toContainText("Picking to Dock");
  await page.getByRole("button", { name: "Fast-forward" }).click();
  await expect(
    line(page, "Pick and pack").getByRole("gridcell").nth(7),
  ).toHaveText(/^\d+%$/);
  await expect(panel).toContainText("90th percentile");

  // A formula says what is wrong with it.
  await panel.getByLabel("Measures").selectOption("A formula");
  await type(page, "Formula", 'average("Nothing")');
  await expect(line(page, "Pick and pack")).toContainText("Nothing");
  await expect(line(page, "Pick and pack").locator(".bad")).toBeVisible();
});

test("a group is made of objects and chosen as one", async ({ page }) => {
  await open(page, "order-list");
  await page.keyboard.press("2");
  await listOf(page, "Object groups").click();
  await page.getByRole("button", { name: "Add a group" }).click();
  await type(page, "Name", "All work");
  await expect(line(page, "All work")).toContainText("Choose them in Details");
  for (const name of ["Picking", "Table 1"]) {
    await details(page).getByLabel(name).check();
  }
  await expect(line(page, "All work")).toContainText("Picking, Table 1");

  // A Downtime can stop it now.
  await page.keyboard.press("1");
  await page.locator(".plate").filter({ hasText: "Label printer" }).click();
  const stops = details(page).getByLabel("Applies to", { exact: true });
  await expect(stops).toHaveValue("tables");
  await stops.selectOption("All work");

  // A group with a Source fits nowhere there. An object that goes, goes from
  // its groups too.
  await page.locator(".plate").filter({ hasText: "Table 1" }).click();
  await page.keyboard.press("Delete");
  await page.keyboard.press("2");
  await expect(line(page, "All work")).not.toContainText("Table 1");
  await expect(line(page, "Packing tables")).toContainText("Table 2");
});

test("a variable of a kind, and choices to choose from", async ({ page }) => {
  await open(page, "order-list");
  await page.keyboard.press("2");
  await listOf(page, "Variables").click();
  await page.getByRole("button", { name: "Add a variable" }).click();
  const panel = details(page);
  await panel.getByLabel("Name", { exact: true }).fill("two words");
  await expect(panel.getByRole("alert").first()).toBeVisible();
  await type(page, "Name", "mode");
  await panel.getByLabel("Kind").selectOption("Choice");
  await type(page, "Choice 1", "slow");
  await panel.getByRole("button", { name: "Add a choice" }).click();
  await type(page, "Choice 2", "fast");
  await panel.getByLabel("Starts at").selectOption("fast");
  // It follows a new name.
  await type(page, "Choice 2", "quick");
  await expect(panel.getByLabel("Starts at")).toHaveValue("quick");
  await expect(line(page, "mode")).toContainText("Choice");
  await expect(page.getByTestId("status")).toHaveText("Ready");
});

test("tables are typed, checked, and read from a file", async ({ page }) => {
  await open(page, "order-list");
  await page.keyboard.press("3");
  await inTree(page, "products").click();
  await page.getByRole("main").getByRole("button", { name: "Rows" }).click();
  const cell = page.getByLabel("pack_time, row 1");
  await cell.fill("soon");
  await expect(cell).toHaveAttribute("title", "Enter a time, such as 4 h.");
  await cell.press("Enter");
  await expect(cell).toHaveValue("2 min");
  await cell.fill("90 s");
  await cell.press("Enter");
  await expect(cell).toHaveValue("90 s");
  await page.getByRole("button", { name: "Add a row" }).click();
  // The new row has no product yet, though the column requires one.
  await expect(page.getByTestId("status")).toContainText("error");
  await page.getByRole("button", { name: "Remove row 6" }).click();
  await expect(page.getByTestId("status")).toHaveText("Ready");

  // A name that changes, changes in formulas too.
  await page.getByRole("button", { name: "Columns", exact: true }).click();
  await inTree(page, "pack_time").click();
  await type(page, "Name", "packing");
  await page.keyboard.press("1");
  await page.locator(".plate").filter({ hasText: "Table 1" }).click();
  await expect(details(page).getByLabel("Processing time")).toHaveValue(
    "products[entity.product].packing * entity.pieces",
  );

  await page.keyboard.press("3");
  await inTree(page, "In this model").click();
  const file = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "From CSV" }).click();
  await (await file).setFiles({
    ...{ name: "Day two.csv", mimeType: "text/csv" },
    buffer: Buffer.from("arrives;kind;pieces\n08:10;Normal;2\n09:30;Express;1"),
  });
  await expect(page.getByLabel("arrives, row 2")).toHaveValue("09:30");
  await page.getByRole("button", { name: "Columns", exact: true }).click();
  await expect(line(page, "arrives")).toContainText("Time of day");
  await expect(line(page, "pieces")).toContainText("Whole number");

  // A Source takes its orders from it.
  await inTree(page, "arrives").click();
  await details(page).getByLabel("Fills").selectOption("Arrival time");
  await page.keyboard.press("1");
  await page.locator(".plate").filter({ hasText: "Orders" }).click();
  await details(page).getByLabel("From a table").selectOption("day_two");
  await page.getByRole("button", { name: "Fast-forward" }).click();
  await expect(
    page.locator(".plate").filter({ hasText: "Dock" }),
  ).toContainText("Completed 2");
});

test("the hours of a week, and other hours on one day", async ({ page }) => {
  await open(page, "shifts-week");
  await page.keyboard.press("2");
  await listOf(page, "Schedules").click();
  const panel = details(page);
  await expect(panel.getByLabel("Name", { exact: true })).not.toHaveValue("");
  await panel.getByRole("button", { name: "Add days" }).click();
  await page.getByRole("button", { name: "Wed 07/01/2026" }).click();
  await page.keyboard.press("Escape");
  await expect(panel.getByLabel("Dates")).toHaveValue("07/01/2026");

  // One setting of many objects, changed in one list.
  await listOf(page, "Settings").click();
  await expect(page.getByRole("grid")).toBeVisible();
  expect(await page.getByRole("row").count()).toBeGreaterThan(5);
});
