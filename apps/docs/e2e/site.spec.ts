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

const model = (page: Page) => page.locator(".jl-model").first();
const fact = (page: Page, name: string) =>
  model(page).locator("dl div").filter({ hasText: name }).locator("dd");

test("a model on the page runs, changes and opens in the studio", async ({
  page,
}) => {
  await page.goto("/docs/");
  await model(page).getByRole("button", { name: "Whole day" }).click();
  const time = fact(page, "Average time in system");
  await expect(time).toHaveText("12.7 min");
  await model(page)
    .getByRole("slider", { name: /Packers/ })
    .fill("2");
  await expect(time).toHaveText("6.1 min");

  await model(page).getByRole("link", { name: "Open in the studio" }).click();
  await expect(page).toHaveURL("/studio/");
  await page.locator(".plate").filter({ hasText: "Packing" }).click();
  await expect(page.getByLabel("Capacity", { exact: true })).toHaveValue("2");
});

test("the studio gets the scenarios and tests of an example", async ({
  page,
}) => {
  await page.goto("/guides/keep-a-model-right/");
  await model(page).getByRole("link", { name: "Open in the studio" }).click();
  await expect(page).toHaveURL("/studio/");
  await expect(page.locator(".plate").first()).toBeVisible();
  await page.keyboard.press("e");
  const sheet = page.getByRole("dialog", { name: "Experiment" });
  await expect(sheet).toContainText("One more in support");
  await expect(sheet.getByRole("region", { name: "Tests" })).toContainText(
    "Expert",
  );
});

test("a model can be watched and paused, in 3D and in the dark", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/reference/objects/service/");
  await model(page).getByRole("button", { name: "Run" }).click();
  await model(page).getByRole("button", { name: "3D" }).click();
  await expect(fact(page, "Clock")).not.toHaveText("08:00");
  await model(page).getByRole("button", { name: "Pause" }).click();
  await expect(model(page).getByRole("button", { name: "Run" })).toBeVisible();
});

test("without motion, the whole day is still there", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/examples/");
  await expect(
    model(page).getByRole("button", { name: "Run", exact: true }),
  ).toHaveCount(0);
  await model(page).getByRole("button", { name: "Whole day" }).click();
  await expect(fact(page, "Entities completed")).toHaveText("82");
});

test("a guess is compared with the computed answer", async ({ page }) => {
  await page.goto("/lessons/near-full-load/");
  const guess = page.getByRole("region", { name: "Make a guess" });
  await guess.scrollIntoViewIfNeeded();
  await expect(page.locator("astro-island[ssr]")).toHaveCount(0);
  await guess.getByRole("slider").fill("10");
  await guess.getByRole("button", { name: "Show the answer" }).click();
  await expect(guess).toContainText("On average 23.1 minutes over 30");
  await expect(guess).toContainText("Your guess is 13.1 minutes too low.");
});

test("a lesson page leads into the lesson", async ({ page }) => {
  await page.goto("/lessons/first-queue/");
  await page
    .getByRole("link", { name: "Take this lesson in the studio" })
    .click();
  await expect(page.getByRole("region", { name: "Lesson" })).toContainText(
    "Step 1 of 6",
  );
});

test("every page fits a phone, and works without scripts", async ({
  browser,
}) => {
  const context = await browser.newContext({
    viewport: { width: 375, height: 700 },
    javaScriptEnabled: false,
  });
  const page = await context.newPage();
  await page.goto("/docs/");
  await expect(
    page.getByRole("img", { name: /a line builds up/ }),
  ).toBeVisible();
  const links = await page
    .locator('.sidebar-content a[href^="/"]')
    .evaluateAll((all) => all.map((a) => (a as HTMLAnchorElement).pathname));
  expect(links.length).toBeGreaterThan(15);
  for (const link of links) {
    await page.goto(link);
    const width = await page
      .locator("html")
      .evaluate((root) => root.scrollWidth);
    expect(width, link).toBeLessThanOrEqual(375);
  }
  await context.close();
});
