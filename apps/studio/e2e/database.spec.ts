import {
  copyFileSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { toHash } from "@jamlong/learn";
import { expect, type Page, test } from "@playwright/test";

const errors: string[] = [];
test.beforeEach(async ({ page }) => {
  errors.length = 0;
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  // Tests can only answer the older way to ask for a file.
  await page.addInitScript(() => {
    Reflect.deleteProperty(window, "showOpenFilePicker");
  });
});
test.afterEach(() => expect(errors).toEqual([]));

const folder = new URL(
  "../../../examples/orders-from-database/",
  import.meta.url,
);
const database = fileURLToPath(new URL("warehouse.db", folder));
const read = (file: string) =>
  JSON.parse(readFileSync(new URL(`${file}.json`, folder), "utf8"));

const tree = (page: Page) =>
  page.getByRole("navigation", { name: "Databases" });
const inTree = (page: Page, name: string) =>
  tree(page)
    .getByRole("treeitem")
    .filter({ hasText: name })
    .getByRole("button")
    .last();
const details = (page: Page) =>
  page.getByRole("complementary", { name: "Details" });
const window = (page: Page) =>
  page.getByRole("dialog", { name: "Connect a database" });
const button = (page: Page, name: string) =>
  page.getByRole("main").getByRole("button", { name, exact: true });

async function choose(page: Page, name: string, files: string[]) {
  const asked = page.waitForEvent("filechooser");
  // Details can have the same button as the page.
  await page.getByRole("button", { name, exact: true }).first().click();
  await (await asked).setFiles(files);
}
async function connect(page: Page, system: string, files: string[]) {
  await tree(page).getByRole("button", { name: "Connect a database" }).click();
  await window(page).getByRole("button", { name: system }).click();
  const name = system === "CSV files" ? "Choose files" : "Choose a file";
  await choose(page, name, files);
}
/** Opens the example without the tables that it copied. */
async function openEmpty(page: Page) {
  const model = read("model");
  model.tables = {};
  model.databases = {};
  await page.goto(`/${toHash({ model, layout: read("layout") })}`);
  await expect(page.getByTestId("status")).not.toHaveText("Ready");
  await page.keyboard.press("3");
}
test("orders of a database run, and need no connection afterwards", async ({
  page,
}) => {
  await openEmpty(page);
  await tree(page).getByRole("button", { name: "Connect a database" }).click();
  await window(page).getByRole("button", { name: "Connect" }).click();
  await expect(window(page).getByRole("status")).toHaveText(
    "Choose a file first.",
  );
  await choose(page, "Choose a file", [database]);
  await window(page).getByRole("button", { name: "Test" }).click();
  await expect(window(page).getByRole("status")).toHaveText(
    "This works. It has 4 tables.",
  );
  await window(page).getByRole("button", { name: "Connect" }).click();
  await expect(window(page)).toBeHidden();

  // A table of the database can be seen before it is copied.
  await expect(page.getByRole("row", { name: /^orders 679/ })).toBeVisible();
  await inTree(page, "products").click();
  await expect(page.getByRole("row", { name: "pick_time" })).toContainText(
    "VARCHAR(12)",
  );
  await page.getByRole("button", { name: "Rows", exact: true }).click();
  await expect(page.getByRole("row", { name: "Mirror" })).toContainText(
    "3 min",
  );
  await button(page, "Copy into the model").click();
  await expect(details(page).getByLabel("Name")).toHaveValue("products");

  // Only the orders of one day.
  await tree(page)
    .getByRole("button", { name: /^orders\b(?!_)/ })
    .click();
  const where = details(page).getByLabel("Only rows");
  await where.fill("arrivd < '2026-01-06'");
  const copy = details(page).getByRole("button", {
    name: "Copy into the model",
  });
  await copy.click();
  await expect(page.getByRole("main")).toContainText(
    "The condition under Only rows does not work: no such column: arrivd.",
  );
  await where.fill("arrived < '2026-01-06'");
  await copy.click();
  await expect(page.getByRole("main")).toContainText("Copied 148 rows.");
  await expect(details(page).getByLabel("Name")).toHaveValue("orders");
  for (const [column, fills] of [
    ["arrived", "Arrival time"],
    ["ship_method", "Entity type"],
    ["sku", "Attribute Product"],
    ["lines", "Attribute Lines"],
  ] as const) {
    await page
      .getByRole("main")
      .getByRole("gridcell", { name: column, exact: true })
      .click();
    await details(page).getByLabel("Fills").selectOption({ label: fills });
  }

  await page.keyboard.press("1");
  await page.locator(".plate").filter({ hasText: "Orders" }).click();
  await details(page)
    .getByLabel("From a table")
    .selectOption({ label: "orders" });
  await expect(page.getByTestId("status")).toHaveText("Ready");
  await page.keyboard.press("3");

  // Nothing is open after the page was loaded again, and the copy is there.
  await page.waitForTimeout(500);
  await page.goto("/");
  await page.getByRole("button", { name: "Database", exact: true }).click();
  await expect(inTree(page, "warehouse.db")).toContainText("closed");
  await inTree(page, "warehouse.db").click();
  await expect(page.getByRole("main")).toContainText(
    "This database is not open.",
  );
  await expect(page.getByTestId("status")).toHaveText("Ready");
});

test("a copy is taken again, in one step that can be undone", async ({
  page,
}) => {
  const own = join(mkdtempSync(join(tmpdir(), "jamlong-")), "orders.csv");
  writeFileSync(own, "no,arrives,lines\n1,08:05,2\n2,08:10,1\n");
  await openEmpty(page);
  await connect(page, "CSV files", [own]);
  await window(page).getByRole("button", { name: "Connect" }).click();
  await inTree(page, "orders").click();
  await button(page, "Copy into the model").click();
  await page.getByRole("gridcell", { name: "arrives", exact: true }).click();
  await details(page).getByLabel("Fills").selectOption("arrival");
  // What comes from the database can only be read.
  await expect(details(page).getByLabel("Data type")).toHaveCount(0);

  writeFileSync(own, "no,arrives,lines\n1,08:05,2\n2,08:10,1\n3,09:00,8\n");
  await choose(page, "Copy again", [own]);
  await expect(page.getByRole("main")).toContainText("Copied 3 rows again.");
  await expect(page.getByRole("row", { name: "arrives" })).toContainText(
    "Arrival time",
  );
  await page.getByRole("button", { name: "Rows", exact: true }).click();
  await expect(page.getByRole("row", { name: "09:00" })).toBeVisible();
  await expect(page.getByRole("main").getByRole("textbox")).toHaveCount(0);
  await page.keyboard.press("Control+z");
  await expect(page.getByRole("row", { name: "09:00" })).toHaveCount(0);
  await expect(page.getByRole("row", { name: "08:10" })).toBeVisible();

  // Something else under that name is no reason to lose the copy.
  copyFileSync(database, own);
  await choose(page, "Copy again", [own]);
  await expect(page.getByRole("main")).toContainText(
    "orders.csv is not a CSV file.",
  );
  await expect(page.getByRole("row", { name: "08:10" })).toBeVisible();
});

test("a browser that can reads a changed file by itself", async ({ page }) => {
  await page.addInitScript(() => {
    let text = "no,lines\n1,2\n";
    let changed = 1;
    Object.assign(window, {
      showOpenFilePicker: async () => [
        {
          getFile: async () =>
            new File([text], "list.csv", { lastModified: changed }),
        },
      ],
      write: (next: string) => {
        text = next;
        changed++;
      },
    });
  });
  await openEmpty(page);
  await tree(page).getByRole("button", { name: "Connect a database" }).click();
  await window(page).getByRole("button", { name: "CSV files" }).click();
  await window(page).getByRole("button", { name: "Choose files" }).click();
  await expect(window(page).getByRole("status")).toHaveText("File: list.csv");
  await window(page).getByRole("button", { name: "Connect" }).click();
  await inTree(page, "list").last().click();
  await button(page, "Copy into the model").click();
  await expect(page.getByRole("main")).toContainText("Copied 1 row.");
  await page.evaluate(() =>
    (window as unknown as { write: (text: string) => void }).write(
      "no,lines\n1,2\n2,5\n",
    ),
  );
  await button(page, "Copy again").click();
  await expect(page.getByRole("main")).toContainText("Copied 2 rows again.");
});

test("a database that is in use cannot be removed", async ({ page }) => {
  const [model, layout] = [read("model"), read("layout")];
  await page.goto(`/${toHash({ model, layout })}`);
  await expect(page.getByTestId("status")).toHaveText("Ready");
  await page.keyboard.press("3");
  await inTree(page, "Warehouse").click();
  await details(page).getByRole("button", { name: "Delete" }).click();
  await expect(page.getByRole("main")).toContainText(
    "Warehouse is used by orders and products, so it cannot be removed yet.",
  );
  await choose(page, "Open warehouse.db", [database]);
  await expect(page.getByRole("row", { name: /^stock 60/ })).toContainText(
    "No",
  );
  await expect(page.getByRole("row", { name: /^orders 679/ })).toContainText(
    "As orders",
  );
});

test("one model that is open twice has its databases twice", async ({
  page,
}) => {
  const [model, layout] = [read("model"), read("layout")];
  const tabs = page.getByRole("tablist", { name: "Open models" });
  for (let i = 1; i <= 2; i++) {
    await page.goto("about:blank");
    await page.goto(`/${toHash({ model, layout })}`);
    await expect(tabs.getByRole("tab")).toHaveCount(i);
  }
  const orders = page.getByRole("row", { name: /^orders 679/ });
  await page.keyboard.press("3");
  await inTree(page, "Warehouse").click();
  await choose(page, "Open warehouse.db", [database]);
  await expect(orders).toBeVisible();

  await tabs.getByRole("tab").first().click();
  await page.keyboard.press("3");
  await inTree(page, "Warehouse").click();
  await expect(orders).toHaveCount(0);
  await choose(page, "Open warehouse.db", [database]);
  await expect(orders).toBeVisible();

  // Closing one leaves the database of the other open.
  await page
    .getByRole("button", { name: /^Close / })
    .first()
    .click();
  await expect(tabs.getByRole("tab")).toHaveCount(1);
  await expect(orders).toBeVisible();
  await inTree(page, "stock").click();
  await button(page, "Copy into the model").click();
  await expect(page.getByRole("main")).toContainText(/Copied \d+ rows/);
});
