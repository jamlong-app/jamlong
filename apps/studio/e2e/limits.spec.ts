// How the studio stays quick, and what it says when something is too much
// (`docs/LIMITS.md`).
import { readFileSync } from "node:fs";
import { toHash } from "@jamlong/learn";
import type { LayoutDocument, ModelDocument } from "@jamlong/schema-types";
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

const seconds = (value: number) => ({ value, unit: "s" as const });
const always = (value: number) => ({
  ...{ from: "constant" as const, value: seconds(value) },
});

/** Separate lines from a Source to a Sink. */
function linesOf(count: number, { every = 1, work = 0.5, atATime = 1 } = {}) {
  const blocks: NonNullable<ModelDocument["blocks"]> = {};
  const connections: NonNullable<ModelDocument["connections"]> = {};
  const places: NonNullable<LayoutDocument["blocks"]> = {};
  const wide = Math.ceil(Math.sqrt(count));
  for (let i = 0; i < count; i++) {
    const [x, y] = [(i % wide) * 60, Math.floor(i / wide) * 12];
    blocks[`in${i}`] = {
      name: `In ${i}`,
      settings: { kind: "source", every: always(every), atATime },
    };
    blocks[`work${i}`] = {
      name: `Work ${i}`,
      settings: { kind: "service", time: always(work), workers: 1 },
    };
    blocks[`out${i}`] = { name: `Out ${i}`, settings: { kind: "sink" } };
    places[`in${i}`] = { x, y };
    places[`work${i}`] = { x: x + 20, y };
    places[`out${i}`] = { x: x + 45, y };
    connections[`a${i}`] = { from: `in${i}`, to: `work${i}` };
    connections[`b${i}`] = { from: `work${i}`, to: `out${i}` };
  }
  const run = { start: "08:00", stop: "16:00" };
  const model = { schemaVersion: 1, name: "Limits", run, blocks, connections };
  const layout = { schemaVersion: 1, blocks: places, connections: {} };
  return { model, layout };
}

type Files = ReturnType<typeof linesOf>;
const open = async (
  page: Page,
  files: Files,
  limits: Record<string, number> = {},
) => {
  await page.addInitScript(
    (own) => {
      localStorage.setItem("jamlong.preferences", JSON.stringify(own));
    },
    { limits },
  );
  await page.goto(`/${toHash(files)}`);
  await expect(page.locator("canvas").first()).toBeVisible();
};
const status = (page: Page) => page.getByTestId("status");
const press = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true }).click();
/** The menu has a button with this name too. */
const run = (page: Page) => page.locator("[data-tour=run]").click();
const message = (page: Page) => page.locator(".message");
const panel = (page: Page) =>
  page.getByRole("region", { name: "Results, output and runs" });
const lines = (page: Page) => panel(page).getByRole("log").getByRole("button");
const pages = (page: Page) =>
  page.getByRole("navigation", { name: "Older and newer lines" });
const engineOf = (page: Page) => {
  const worker = page.workers().find((it) => it.url().includes("engine"));
  if (!worker) throw new Error("no engine");
  return worker;
};

test("a run pauses at the limit, says where, and goes on", async ({ page }) => {
  const files = linesOf(1, { every: 1, atATime: 10, work: 1000 });
  await open(page, files, { orders: 2000 });
  await press(page, "Fast-forward");
  await expect(message(page)).toHaveText(
    /^Paused with 2,000 orders in the model\. Most of them are at Work 0\. Fast-forward goes on\./,
  );
  await expect(status(page)).toHaveText("Paused");
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue("Work 0");
  await press(page, "Fast-forward");
  await expect(status(page)).toContainText("Finished");
  await expect(message(page)).toHaveCount(0);
});

test("a run pauses at the limit of events", async ({ page }) => {
  await open(page, linesOf(1), { events: 10_000 });
  await press(page, "Fast-forward");
  await expect(message(page)).toContainText("Paused after 10,000 events.");
  await press(page, "Fast-forward");
  await expect(status(page)).toContainText("Finished");
});

test("too much for any computer is an error at its object", async ({
  page,
}) => {
  await open(page, linesOf(1, { atATime: 4_000_000_000 }));
  await expect(message(page)).toContainText("This can be at most 100,000");
  await message(page).getByRole("button", { name: "Show" }).click();
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue("In 0");
});

test("many orders that nobody serves end with an error, and it goes on", async ({
  page,
}) => {
  const files = linesOf(1, { every: 0.1, atATime: 50_000, work: 1000 });
  await open(page, files, { orders: 5_000_000 });
  await press(page, "Fast-forward");
  await expect(message(page)).toContainText("5,000,000 orders", {
    timeout: 60_000,
  });
  await expect(status(page)).toContainText("1 error");
  await page.locator(".plate").filter({ hasText: "In 0" }).click();
  const many = page.getByLabel("At a time", { exact: true });
  await many.fill("1");
  await many.press("Enter");
  const every = page.getByLabel("One every", { exact: true });
  await every.fill("100 s");
  await every.press("Enter");
  await press(page, "Fast-forward");
  await expect(status(page)).toContainText("Finished");
});

test("when the engine crashes, another one takes over", async ({ page }) => {
  await open(page, linesOf(1));
  await run(page);
  await expect(status(page)).toHaveText("Running");
  await engineOf(page).evaluate(() =>
    self.postMessage({ type: "crashed", message: "test", bytes: 5 * 2 ** 30 }),
  );
  await expect(status(page)).toContainText("1 error");
  await expect(message(page)).toContainText("ran out of memory");
  await press(page, "Fast-forward");
  await expect(status(page)).toContainText("Finished");
  // For whoever looks into it.
  expect(errors.splice(0)).toEqual(["test 5120 MB"]);
});

test("a silent engine can be stopped", async ({ page }) => {
  await open(page, linesOf(1));
  await run(page);
  await expect(status(page)).toHaveText("Running");
  void engineOf(page)
    .evaluate(() => {
      while (true);
    })
    .catch(() => {});
  await expect(message(page)).toContainText("has not answered", {
    timeout: 15_000,
  });
  await press(page, "Stop the engine");
  await expect(status(page)).toContainText("1 error");
  await expect(message(page)).toContainText("You stopped the engine");
  await press(page, "Fast-forward");
  await expect(status(page)).toContainText("Finished");
});

test("the output waits while a run is too fast, then has every line", async ({
  page,
}) => {
  // 8 hours with an order each 0.4 s make more lines than the engine keeps.
  await open(page, linesOf(1, { every: 0.4, work: 0.2 }), { log: 200 });
  await panel(page)
    .getByRole("button", { name: "Output", exact: true })
    .click();
  const speed = async (name: string) => {
    await page.getByRole("button", { name: /^Speed/ }).click();
    await page.getByRole("button", { name, exact: true }).click();
  };
  await speed("x5");
  await run(page);
  await expect(lines(page).first()).toBeVisible();
  await speed("x600");
  await expect(panel(page)).toContainText("too many to read");
  await expect(lines(page)).toHaveCount(0);
  await press(page, "Pause");
  await expect(lines(page).first()).toBeVisible();

  await press(page, "Fast-forward");
  await expect(status(page)).toContainText("Finished");
  await expect(lines(page)).toHaveCount(150);
  const part = pages(page).getByRole("status");
  const [, all = ""] = (await part.textContent())?.match(/ of ([\d,]+)$/) ?? [];
  const count = Number(all.replaceAll(",", ""));
  expect(count).toBeGreaterThan(200_000);

  await press(page, "Oldest");
  await expect(part).toHaveText(`Lines 1 to 150 of ${all}`);
  await expect(lines(page).last()).toContainText("08:00:00.000");
  await expect(
    pages(page).getByRole("button", { name: "Older" }),
  ).toBeDisabled();
  if (process.env.SHOTS) {
    await page.screenshot({ path: `${process.env.SHOTS}/output.png` });
  }
  await press(page, "Newer");
  await expect(part).toHaveText(`Lines 151 to 300 of ${all}`);
  await press(page, "Older");
  await expect(part).toHaveText(`Lines 1 to 150 of ${all}`);
  await press(page, "Newest");
  await expect(part).toContainText(`to ${all} of ${all}`);

  // A filter finds lines that the engine has dropped long ago.
  await panel(page).getByLabel("Search the output").fill("order 7 leaves");
  await expect(lines(page).first()).toContainText("08:00:");

  await panel(page).getByLabel("Search the output").fill("");
  const saving = page.waitForEvent("download");
  await panel(page).getByRole("button", { name: "CSV" }).click();
  const text = readFileSync(await (await saving).path(), "utf8");
  // The first row has the names of the columns.
  expect(text.trimEnd().split("\r\n")).toHaveLength(count + 1);
});

test("only an even part of many orders shows, and few names", async ({
  page,
}) => {
  await open(page, linesOf(40, { every: 1, work: 100 }), {
    ...{ shown: 100, gliding: 50, labels: 30 },
  });
  await expect(page.locator(".shown")).toHaveText("Zoom in to see all names");
  await expect(page.locator(".plate")).toHaveCount(0);
  await page.getByRole("button", { name: "Zoom in" }).click({ clickCount: 6 });
  await expect(page.locator(".plate").first()).toBeVisible();
  expect(await page.locator(".plate").count()).toBeLessThanOrEqual(30);
  await run(page);
  await expect(page.locator(".shown")).toContainText(
    /Showing [\d,]+ of [\d,]+ moving orders/,
  );
  if (process.env.SHOTS) {
    await page.screenshot({ path: `${process.env.SHOTS}/shown.png` });
  }
});

test("limits are changed in their window, up to the hard cap", async ({
  page,
}) => {
  await open(page, linesOf(1));
  await page.getByRole("menubar").getByRole("button", { name: "View" }).click();
  await page.getByRole("menuitem", { name: "Limits…" }).click();
  const sheet = page.getByRole("dialog", { name: "Limits" });
  const field = sheet.getByLabel("Orders in the model at once");
  await expect(field).toHaveValue("1,000,000");
  await field.fill("6000000");
  await expect(sheet.getByRole("alert")).toHaveText(
    "This can be 5,000,000 at most.",
  );
  await field.fill("20000");
  await field.blur();
  await expect(field).toHaveValue("20,000");
  if (process.env.SHOTS) {
    await page.screenshot({ path: `${process.env.SHOTS}/limits.png` });
  }
  await sheet.getByRole("button", { name: "Close" }).click();
  const saved = await page.evaluate(() =>
    localStorage.getItem("jamlong.preferences"),
  );
  expect(JSON.parse(saved ?? "{}").limits).toEqual({ orders: 20_000 });
});

test("too many objects bring advice, and still run", async ({ page }) => {
  await open(page, linesOf(3), { objects: 5 });
  await expect(message(page)).toContainText("9 objects");
  await press(page, "Fast-forward");
  await expect(status(page)).toContainText("Computed in");
});
