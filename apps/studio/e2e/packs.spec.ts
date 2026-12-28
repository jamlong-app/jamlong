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

const status = (page: Page) => page.getByTestId("status");
const plate = (page: Page, name: string) =>
  page.locator(".plate").filter({ hasText: name });

test("a part of a pack works like any object, and can be opened", async ({
  page,
}) => {
  await page.goto("/");
  const objects = page.getByRole("complementary", { name: "Objects" });
  await objects.getByPlaceholder("Find an object").fill("dock");
  // Parts are found by their name, in the group of their pack.
  await expect(objects.getByText("Warehousing")).toBeVisible();
  await expect(objects.getByText("Manufacturing")).toHaveCount(0);
  await objects.getByRole("button", { name: "Receiving dock" }).click();
  await expect(plate(page, "Receiving dock")).toBeVisible();

  const details = page.getByRole("complementary", { name: "Details" });
  await details.getByLabel("Pallets in each truck").fill("5");
  await page.keyboard.press("Enter");
  // The name of a time stands above its shortest and longest.
  await expect(details.getByText("Unloading each pallet")).toBeVisible();

  await page
    .getByRole("button", { name: /^Add the next object after/ })
    .click();
  await page.getByRole("menuitem", { name: "Sink" }).click();
  await expect(status(page)).toHaveText("Ready");
  await page.getByRole("button", { name: "Fast-forward" }).click();
  await expect(status(page)).toHaveText(/^Finished/);

  await plate(page, "Receiving dock").dblclick();
  await expect(plate(page, "Doors")).toBeVisible();
  await expect(plate(page, "Trucks")).toBeVisible();
});

test("the warehouse compares another number of forklifts", async ({ page }) => {
  await page.goto("/");
  await page
    .getByRole("button", { name: "Open the template: Warehouse" })
    .click();
  await expect(plate(page, "Forklifts")).toBeVisible();
  // At first, names do not cover each other. Pointing at an object shows its own.
  await expect(plate(page, "Put away 1")).toHaveCount(0);

  await page.keyboard.press("e");
  const sheet = page.getByRole("dialog", { name: "Experiment" });
  await sheet.getByRole("button", { name: "Add a scenario" }).click();
  // What the other scenarios change is one click away.
  await sheet.getByRole("button", { name: "Forklifts: how many" }).click();
  await sheet.getByLabel("How many", { exact: true }).fill("33");
  await page.keyboard.press("Enter");
  await expect(sheet.getByRole("cell", { name: "33" })).toBeVisible();
  await sheet.getByRole("button", { name: "Run experiment" }).click();
  await expect(page.getByTestId("experiment-status")).toHaveText(
    "All 100 runs are done",
  );
  // Few are too few, and 33 do hardly better than 30.
  const pallets = "Full pallets: average time to finish";
  await sheet.getByLabel("What to compare").selectOption({ label: pallets });
  const row = sheet.getByRole("row", { name: "24 forklifts" }).first();
  await expect(row).toContainText("More, and not by chance");
});
