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

const paused = (page: Page, selector: string) =>
  page.locator(selector).evaluate((film: HTMLVideoElement) => film.paused);

test("try it now opens the studio, and GitHub is next to it", async ({
  page,
}) => {
  await page.goto("/");
  const main = page.getByRole("main");
  await expect(
    main.getByRole("link", { name: "GitHub", exact: true }),
  ).toHaveAttribute("href", "https://github.com/jamlong-app/jamlong");
  await main.getByRole("link", { name: "Try it now" }).first().click();
  await expect(page).toHaveURL("/studio/");
  await expect(page).toHaveTitle(/Jamlong studio/);
});

test("the head says what search engines and shared links show", async ({
  page,
  request,
}) => {
  await page.goto("/");
  await expect(page).toHaveTitle(
    "Open-source warehouse simulation software | Jamlong",
  );
  const head = (selector: string, name: string) =>
    page.locator(`head ${selector}`).getAttribute(name);
  expect(await head("link[rel=canonical]", "href")).toMatch(/^https:.*\/$/);
  const description = await head("meta[name=description]", "content");
  expect(description?.length).toBeLessThan(160);
  const picture = await head('meta[property="og:image"]', "content");
  const { pathname } = new URL(picture ?? "");
  expect((await request.get(pathname)).status()).toBe(200);

  const robots = await (await request.get("/robots.txt")).text();
  const maps = [...robots.matchAll(/Sitemap: (.*)/g)].map(([, url]) => url);
  expect(maps).toHaveLength(2);
  for (const map of maps) {
    expect((await request.get(new URL(map).pathname)).status()).toBe(200);
  }
});

test("only the film that can be seen plays, and pause stops it", async ({
  page,
}) => {
  await page.goto("/");
  const film = ".hero .film:not(.plan) video";
  await expect.poll(() => paused(page, film)).toBe(false);
  expect(await paused(page, "#uses video")).toBe(true);

  await page.getByRole("button", { name: "Plan", exact: true }).click();
  await expect.poll(() => paused(page, ".hero .plan video")).toBe(false);
  await expect.poll(() => paused(page, film)).toBe(true);

  await page.getByRole("button", { name: "Pause" }).click();
  await expect.poll(() => paused(page, ".hero .plan video")).toBe(true);
  await expect(page.getByRole("button", { name: "Play" })).toBeVisible();
});

test("pointing at a reason shows its details", async ({ page }) => {
  await page.goto("/");
  const reason = page.getByRole("button", { name: /Plan staff for the rush/ });
  await reason.hover();
  await expect(reason).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByText(/Shifts, breaks and busy hours/)).toBeVisible();
  await expect(page.getByText(/This robot gets eight/)).toBeHidden();
});

test("one cashier fewer makes the line long", async ({ page }) => {
  await page.goto("/");
  const section = page.locator("#checkouts");
  await expect(section).toContainText("3.7 min");
  await section.getByRole("button", { name: "1", exact: true }).click();
  await expect(section).toContainText("37 min");
  await expect(section).toContainText("from 37 minutes to 4 minutes");
  await section.getByRole("slider").fill("3");
  await expect(section).toContainText("One shopper every 3.0 minutes");
});

test("another fleet changes the file, the tests and the result", async ({
  page,
}) => {
  await page.goto("/");
  const section = page.locator("#diff");
  await expect(section.getByText('"size": 24,')).toBeVisible();
  await expect(section.getByText("exit 1").first()).toBeVisible();
  await section.getByRole("button", { name: "30", exact: true }).click();
  await expect(section.locator(".big")).toHaveText("48 min");
  await expect(section.getByText("no changes")).toBeVisible();
  await expect(section.getByText("exit 0").first()).toBeVisible();
});

test("four computers end with the same number", async ({ page }) => {
  await page.goto("/");
  await page.locator("#same .computer").last().scrollIntoViewIfNeeded();
  // Without motion, the day is over at once.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(page.locator("#same .time")).toHaveText(
    Array(4).fill("16:00, done"),
  );
  const means = await page.locator("#same .mean").allTextContents();
  expect(means[0].length).toBeGreaterThan(12);
  expect(new Set(means).size).toBe(1);
});

test("a prompt of the agent changes the floor", async ({ page }) => {
  await page.goto("/");
  const section = page.locator("#ai");
  await section.getByRole("button", { name: /^Prompt 3/ }).click();
  await expect(section.locator(".said li:visible")).toHaveCount(3);
  await expect(
    section.getByRole("img", { name: /after prompt 3/ }),
  ).toBeVisible();
});

test("the page fits every screen", async ({ page }) => {
  for (const width of [360, 768, 1024, 1920]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/");
    const content = await page
      .locator("html")
      .evaluate((root) => root.scrollWidth);
    expect(content, `at ${width} pixels`).toBeLessThanOrEqual(width);
  }
});

test("without scripts, all the text is there", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Run the warehouse before you build it.",
  );
  for (const text of [
    /Let a machine break down/,
    /One more cashier cuts the wait/,
    /Add a rack with stock behind the tables/,
  ]) {
    await expect(page.getByText(text)).toBeVisible();
  }
  await context.close();
});
