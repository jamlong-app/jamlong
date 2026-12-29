// Values that vary: the function in the field, its picture, and the ways to
// vary that people choose from.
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
  await page.locator(".plate").filter({ hasText: "Packing" }).click();
});
test.afterEach(() => expect(errors).toEqual([]));

const work = (page: Page) => page.getByRole("region", { name: "Processing" });
const time = (page: Page) => work(page).getByLabel("Processing time");
const vary = async (page: Page, name: string) => {
  await work(page).getByRole("button", { name: "Distribution" }).click();
  await page
    .getByRole("dialog", { name: "Distribution" })
    .getByRole("button", { name })
    .click();
};

test("the picker writes the function, and the parts rewrite it", async ({
  page,
}) => {
  await expect(time(page)).toHaveValue("exponential(4 min)");
  await vary(page, "Lognormal");
  await expect(time(page)).toHaveValue("lognormal(4 min, 2 min)");
  await work(page).getByLabel("Standard deviation").fill("3 min");
  await expect(time(page)).toHaveValue("lognormal(4 min, 3 min)");
  await time(page).fill("gamma(6 min, 2 min)");
  await expect(work(page).getByLabel("Mean")).toHaveValue("6 min");
  await expect(
    work(page).getByRole("button", { name: "Distribution" }),
  ).toContainText("Gamma");
  // A longer formula has no parts.
  await time(page).fill("1 min + exponential(4 min)");
  await expect(
    work(page).getByRole("button", { name: "Distribution" }),
  ).toContainText("Formula");
  await expect(work(page).getByLabel("Mean")).toHaveCount(0);

  await page.getByRole("button", { name: "Fast-forward" }).click();
  await expect(page.getByTestId("status")).toHaveText(/^Finished/);
});

test("the picture shows only while the field is in use", async ({ page }) => {
  const picture = work(page).locator(".likely").first();
  await page.mouse.move(0, 0);
  await expect(picture).toBeHidden();
  await time(page).hover();
  await expect(picture).toBeVisible();
  await expect(picture).toContainText("Mean 4 min");
  await page.mouse.move(0, 0);
  await expect(picture).toBeHidden();
  await time(page).focus();
  await expect(picture).toBeVisible();
  await time(page).fill("normal(4 min, 3 min)");
  await expect(picture).toContainText("would be below 0");
  // What is wrong takes its place, and the model keeps what was right.
  await time(page).fill("normal(4 min, 3 m)");
  await expect(work(page).getByRole("alert")).toBeVisible();
  await expect(picture).toHaveCount(0);
  await time(page).press("Escape");
  await expect(time(page)).toHaveValue("normal(4 min, 3 min)");
  await expect(picture).toBeHidden();
});

test("a list of values, by hand and from a file", async ({ page }) => {
  await vary(page, "Empirical");
  await expect(time(page)).toHaveValue(
    "values(2 min, 30, 4 min, 50, 7 min, 20)",
  );
  await work(page).getByLabel("Share of value 3").fill("120");
  await expect(work(page).locator(".own-values")).toContainText("60%");
  await work(page).getByRole("button", { name: "Remove value 1" }).click();
  await work(page).getByRole("button", { name: "Add a value" }).click();
  await expect(time(page)).toHaveValue(
    "values(4 min, 50, 7 min, 120, 7 min, 120)",
  );
  const picked = page.waitForEvent("filechooser");
  await work(page).getByRole("button", { name: "From CSV" }).click();
  await (await picked).setFiles({
    ...{ name: "times.csv", mimeType: "text/csv" },
    buffer: Buffer.from("Time\n3 min\n90 s\n3 min\n"),
  });
  await expect(time(page)).toHaveValue("values(90 s, 1, 3 min, 2)");
});

test("the picker works with the keyboard, and closes with Escape", async ({
  page,
}) => {
  const button = work(page).getByRole("button", { name: "Distribution" });
  await button.focus();
  await page.keyboard.press("Enter");
  const picker = page.getByRole("dialog", { name: "Distribution" });
  await expect(
    picker.getByRole("button", { name: "Exponential" }),
  ).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(picker).toContainText("equally likely");
  // A table is for later.
  await picker.getByRole("button", { name: "From a table" }).focus();
  await page.keyboard.press("Enter");
  await expect(picker).toContainText("Not available yet");
  await page.keyboard.press("Escape");
  await expect(picker).toHaveCount(0);
  await expect(button).toBeFocused();
  await expect(time(page)).toHaveValue("exponential(4 min)");
});

test("the number of orders at a time can vary", async ({ page }) => {
  await page.locator(".plate").filter({ hasText: "Orders arrive" }).click();
  const details = page.getByRole("complementary", { name: "Details" });
  await details.getByLabel("Entities per arrival").fill("math.random(1, 5)");
  await expect(details.getByLabel("Minimum")).toHaveValue("1");
  await details.getByLabel("Maximum", { exact: true }).fill("3");
  await expect(details.getByLabel("Entities per arrival")).toHaveValue(
    "math.random(1, 3)",
  );
  await details.getByLabel("Entities per arrival").fill("2.5");
  await expect(details.getByRole("alert")).toBeVisible();
});
