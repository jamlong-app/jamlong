import { readdirSync, readFileSync } from "node:fs";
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
const open = (page: Page, name: string) => {
  const [model, layout] = [read(name, "model"), read(name, "layout")];
  return page.goto(`/${toHash({ model, layout })}`);
};
/** Goes to one of the lists in the Definitions tab. */
async function define(page: Page, list: string) {
  await page.getByRole("button", { name: "Definitions", exact: true }).click();
  const lists = page.getByRole("navigation", { name: "Definitions" });
  await lists.getByRole("button", { name: list }).click();
}
const toWork = (page: Page) =>
  page.getByRole("button", { name: "Workspace", exact: true }).click();
const status = (page: Page) => page.getByTestId("status");

// One test each, so that more examples do not run into the time limit of one.
for (const name of readdirSync(examples)) {
  test(`the example ${name} runs in the studio, to the end`, async ({
    page,
  }) => {
    await open(page, name);
    await expect(status(page)).toHaveText("Ready");
    await page.getByRole("button", { name: "Fast-forward" }).click();
    // The lesson about a warehouse begins with racks that nothing leaves.
    const isStart = name === "small-warehouse";
    await expect(status(page)).toHaveText(
      isStart ? /^1 warning Computed/ : /^Finished/,
    );
    if (process.env.SHOTS) {
      await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
    }
  });
}

test("exits have numbers, and Details changes them", async ({ page }) => {
  await open(page, "rework");
  const tag = page.getByRole("button", { name: "Link Check → Not right" });
  await expect(tag).toContainText("Exit 1");
  await tag.click();
  const details = page.getByRole("complementary", { name: "Details" });
  await details.getByLabel("Ranking", { exact: true }).selectOption("Exit 2");
  await expect(tag).toContainText("Exit 2");
  await expect(
    page.getByRole("button", { name: "Link Check → Shipped" }),
  ).toContainText("Exit 1");

  // The share only counts for one of the rules.
  await page.locator(".plate").filter({ hasText: "Check" }).click();
  await expect(details.getByLabel("Exit 1 probability")).toHaveValue("15%");
  await details.getByLabel("Routing rule").selectOption("Round robin");
  await expect(details.getByLabel("Exit 1 probability")).toHaveCount(0);
});

test("workers follow a schedule, and a machine breaks down", async ({
  page,
}) => {
  await open(page, "single-server-two");
  await expect(status(page)).toHaveText("Ready");
  const objects = page.getByRole("complementary", { name: "Objects" });
  const details = page.getByRole("complementary", { name: "Details" });
  await define(page, "Schedules");
  await page.getByRole("button", { name: "Add a schedule" }).click();
  await details.getByLabel("Number from time 1", { exact: true }).fill("0");
  await details.getByLabel("Time 2", { exact: true }).fill("25:00");
  // A schedule that nothing follows yet has a warning too.
  await expect(
    details.getByRole("alert").filter({ hasText: "time of the day" }),
  ).toBeVisible();
  await details.getByLabel("Time 2", { exact: true }).fill("10:00");
  await details.getByRole("button", { name: "Remove time 4" }).click();
  await details.getByRole("button", { name: "Remove time 3" }).click();
  await details.getByRole("button", { name: "Add a time" }).click();
  await expect(details.getByLabel("Time 3", { exact: true })).toHaveValue(
    "11:00",
  );
  await details.getByRole("button", { name: "Remove time 3" }).click();
  await toWork(page);

  const packing = page.locator(".plate").filter({ hasText: "Packing" });
  await packing.click();
  await details
    .getByLabel("Schedule", { exact: true })
    .selectOption({ label: "Schedule" });
  await expect(details.getByLabel("At the end")).toBeVisible();

  // Nobody works before 10:00.
  await page.getByLabel(/Type a time to jump/).fill("9:30");
  await page.keyboard.press("Enter");
  await expect(packing).toContainText("Processing 0/0");

  await objects.getByRole("button", { name: "Downtime" }).click();
  await expect(details.getByLabel("Applies to", { exact: true })).toHaveValue(
    "packing",
  );
  await page.getByRole("button", { name: "Fast-forward" }).click();
  await expect(status(page)).toHaveText(/^Finished/);
  await expect(page.locator(".totals")).toContainText(/\d+ times, \d+%/);
});

test("types and attributes decide how long work takes", async ({ page }) => {
  await open(page, "single-server");
  await expect(status(page)).toHaveText("Ready");
  const details = page.getByRole("complementary", { name: "Details" });
  await define(page, "Attributes");
  await page.getByRole("button", { name: "Add an attribute" }).click();
  await details.getByLabel("Name", { exact: true }).fill("Lines");
  await define(page, "Entity types");
  await page.getByRole("button", { name: "Add a type" }).click();
  await details.getByLabel("Lines").fill("4");
  await details.getByRole("button", { name: "Orange" }).click();
  await toWork(page);

  await page.locator(".plate").filter({ hasText: "Orders arrive" }).click();
  await details.getByLabel("Entity type", { exact: true }).selectOption("Type");
  await page.locator(".plate").filter({ hasText: "Packing" }).click();
  const work = details.getByRole("region", { name: "Processing" });
  await work.getByRole("button", { name: "Distribution" }).click();
  await page.getByRole("button", { name: "From an attribute" }).click();
  await work.getByLabel("Time for each").fill("30 s");
  await details.getByLabel("Renege after").fill("soon");
  await expect(details.getByRole("alert")).toBeVisible();
  await details.getByLabel("Renege after").fill("1 min");
  await page.getByRole("button", { name: "Fast-forward" }).click();
  await expect(status(page)).toHaveText(/^Finished/);
  const totals = page.locator(".totals");
  await expect(totals).toContainText("Reneged");
  await expect(totals).toContainText(/Type\d+ in 2\.\d min/);

  // Four lines at 30 s each, for every order.
  await page
    .getByRole("region", { name: "Results, output and runs" })
    .getByRole("button", { name: "Output", exact: true })
    .click();
  await page.getByLabel("Search the output").fill("takes");
  await expect(page.locator(".line").first()).toContainText("takes 2.0 min");
  await page.getByLabel("Search the output").fill("reneges");
  await expect(page.locator(".line").first()).toContainText("after 1.0 min");
});
