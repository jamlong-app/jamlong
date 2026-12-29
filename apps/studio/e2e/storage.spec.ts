// Racks: from an empty floor to the results, and the example warehouse.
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

const read = (name: string, file: string) =>
  JSON.parse(
    readFileSync(
      new URL(`../../../examples/${name}/${file}.json`, import.meta.url),
      "utf8",
    ),
  );
const open = async (page: Page, name: string) => {
  const [model, layout] = [read(name, "model"), read(name, "layout")];
  await page.goto(`/${toHash({ model, layout })}`);
  await expect(page.locator(".plate").first()).toBeVisible();
};
const details = (page: Page) =>
  page.getByRole("complementary", { name: "Details" });
const finish = async (page: Page) => {
  await page.getByRole("button", { name: "Fast-forward" }).click();
  await expect(page.getByTestId("status")).toHaveText(/^Finished/);
};

test("a Storage fills up to what it holds", async ({ page }) => {
  await open(page, "single-server");
  const objects = page.getByRole("complementary", { name: "Objects" });
  const plates = page.locator(".plate");
  // After Packing, in place of the way out.
  await plates.filter({ hasText: "Shipped" }).click();
  await page.keyboard.press("Delete");
  await objects.getByRole("button", { name: "Store", exact: true }).click();
  await objects.getByRole("button", { name: "Link", exact: true }).click();
  await plates.filter({ hasText: "Packing" }).click();
  await plates.filter({ hasText: "Store" }).click();
  await objects.getByRole("button", { name: "Storage", exact: true }).click();
  const form = details(page);
  // 5 along, 2 high, on both sides.
  await form.getByLabel("Places along").fill("5");
  await form.getByLabel("Levels").fill("2");
  await page.keyboard.press("Enter");
  await expect(form.getByLabel("Lifting speed")).toBeVisible();
  await form.getByLabel("Moved by", { exact: true }).selectOption("nobody");
  await expect(form.getByLabel("Lifting speed")).toHaveCount(0);
  // It warns that nothing takes orders out again.
  await page.getByRole("button", { name: "Fast-forward" }).click();
  await expect(page.getByTestId("status")).toHaveText(/^1 warning Computed/);
  await expect(plates.filter({ hasText: "Storage" })).toContainText(
    "In use 20/20",
  );
  await expect(page.getByText(/places in use, 20 at most/)).toBeVisible();
});

test("the example warehouse runs, and tells what happened there", async ({
  page,
}) => {
  await open(page, "high-bay");
  await page.getByRole("button", { name: "3D", exact: true }).click();
  await finish(page);
  const racks = page.locator(".plate").filter({ hasText: "High bay" });
  await expect(racks).toContainText(/In use \d+\/240/);
  await expect(page.getByText(/places in use, \d+ at most/)).toBeVisible();
  await racks.click();
  await expect(
    details(page).getByText("Taken out", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Output", exact: true }).click();
  const log = page.getByRole("log", { name: "Output" });
  await expect(log).toContainText("is taken out after");
  await expect(log).toContainText("is in its place");
});

test("a run stops when an entity is taken out", async ({ page }) => {
  await open(page, "high-bay");
  await page.locator(".plate").filter({ hasText: "High bay" }).click();
  await details(page).getByLabel("an entity is taken out").check();
  await page.getByRole("button", { name: "Fast-forward" }).click();
  await expect(page.getByText(/The run stopped at 08:/)).toBeVisible();
});
