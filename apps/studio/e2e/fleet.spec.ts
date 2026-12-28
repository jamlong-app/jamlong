// Vehicles that carry orders over links, from the form to the results.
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

test("a link gets a Fleet of its own, in one step", async ({ page }) => {
  await open(page, "single-server");
  const plates = page.locator(".plate");
  const before = await plates.count();
  const link = page.getByRole("button", {
    name: "Link Orders arrive → Packing",
  });
  await link.click();
  const movedBy = details(page).getByLabel("Moved by", { exact: true });
  await expect(details(page).getByLabel("Speed")).toBeVisible();
  await movedBy.selectOption("A new Fleet…");
  await expect(plates).toHaveCount(before + 1);
  await expect(movedBy.locator("option:checked")).toHaveText("Fleet");
  // The Fleet says how fast they go, and not the link.
  await expect(details(page).getByLabel("Speed")).toHaveCount(0);

  await details(page).getByRole("button", { name: "Go to Fleet" }).click();
  await details(page).getByLabel("How many").fill("3");
  await page.keyboard.press("Enter");
  const fleet = plates.filter({ hasText: "Fleet" });
  await finish(page);
  await expect(fleet).toContainText(/In use \d\/3/);
  await expect(page.getByText(/\d+ delivered, wait for/)).toBeVisible();

  // The number, then the Fleet and the choice at the link together.
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+z");
  await expect(plates).toHaveCount(before);
  await link.click();
  await expect(movedBy.locator("option:checked")).toHaveText(
    "Nobody, they move by themselves",
  );
});

test("the output tells what vehicles do, and links outlive their Fleet", async ({
  page,
}) => {
  await open(page, "forklifts-battery");
  await finish(page);
  await page.getByRole("button", { name: "Output", exact: true }).click();
  await page.locator(".plate").filter({ hasText: "Forklifts" }).click();
  await expect(page.getByRole("log", { name: "Output" })).toContainText(
    "A vehicle has delivered",
  );

  await page.keyboard.press("Delete");
  await expect(
    page.locator(".plate").filter({ hasText: "Forklifts" }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Link Dock → In the racks" }).click();
  await expect(
    details(page).getByLabel("Moved by", { exact: true }),
  ).toHaveValue("");
});
