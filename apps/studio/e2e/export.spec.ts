import { readFileSync, writeFileSync } from "node:fs";
import { parseCsv } from "@jamlong/document";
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
/** Does something that saves a file, and reads it. */
const saved = async (page: Page, act: () => Promise<unknown>) => {
  const [file] = await Promise.all([page.waitForEvent("download"), act()]);
  const content = readFileSync(await file.path(), "utf8");
  return { name: file.suggestedFilename(), content };
};
const panel = (page: Page) =>
  page.getByRole("region", { name: "Results, output and runs" });

test("tables for a spreadsheet", async ({ page }) => {
  const [model, layout] = [
    read("single-server", "model"),
    read("single-server", "layout"),
  ];
  await page.goto(`/${toHash({ model, layout })}`);
  await page.getByRole("button", { name: "Fast-forward" }).click();
  await expect(page.getByTestId("status")).toHaveText(/^Finished/);
  const csv = panel(page).getByRole("button", { name: "CSV" });

  const results = await saved(page, () => csv.click());
  expect(results.name).toBe("Single server results.csv");
  const rows = parseCsv(results.content);
  expect(rows[0]).toEqual(["Object", "Result", "Value", "Unit"]);
  const time = rows.find(([, what]) => what === "Average time to finish");
  expect(time?.[0]).toBe("Whole model");
  expect(Number(time?.[2])).toBeGreaterThan(240);
  expect(time?.[3]).toBe("seconds");

  await panel(page).getByRole("button", { name: "Runs", exact: true }).click();
  const runs = await saved(page, () => csv.click());
  expect(parseCsv(runs.content)[1]?.[2]).toBe("Scenario 1");

  await panel(page)
    .getByRole("button", { name: /^Output/ })
    .click();
  const output = await saved(page, () => csv.click());
  const lines = parseCsv(output.content);
  expect(lines.length).toBeGreaterThan(300);
  expect(lines[1]?.[0]).toMatch(/^08:0/);
});

test("the times of a schedule come from a table", async ({ page }) => {
  const [model, layout] = [
    read("call-centre", "model"),
    read("call-centre", "layout"),
  ];
  await page.goto(`/${toHash({ model, layout })}`);
  const [, schedule] = Object.entries<{
    name: string;
    settings: { kind: string };
  }>(model.blocks).find(([, it]) => it.settings.kind === "schedule") ?? [
    "",
    null,
  ];
  await page
    .locator(".plate")
    .filter({ hasText: schedule?.name ?? "" })
    .click();
  const button = page.getByRole("button", { name: "From a CSV file" });
  const choose = async (content: string) => {
    const path = test.info().outputPath("times.csv");
    writeFileSync(path, content);
    const [chooser] = await Promise.all([
      page.waitForEvent("filechooser"),
      button.click(),
    ]);
    await chooser.setFiles(path);
  };
  await choose("From;People\n8:00;3\n12:00;5\n");
  await expect(page.getByLabel("Time 2", { exact: true })).toHaveValue("12:00");
  await expect(page.getByLabel("Number from time 2")).toHaveValue("5");
  await choose("nothing in here");
  await expect(page.locator(".message")).toContainText("This file has no rows");
});

test("a report is one page that needs nothing else", async ({
  page,
  context,
}) => {
  const all = {
    model: read("steady-machine", "model"),
    layout: read("steady-machine", "layout"),
    experiments: { ...read("steady-machine", "experiments"), replications: 6 },
    tests: read("steady-machine", "tests"),
  };
  // A name must never become a part of the page.
  all.model.name = "<img src=x onerror=alert(1)> & co";
  await page.goto(`/${toHash(all)}`);
  await expect(page.locator(".plate").first()).toBeVisible();
  await page.keyboard.press("e");
  const sheet = page.getByRole("dialog", { name: "Experiment" });
  await sheet.getByRole("button", { name: "Run experiment" }).click();
  await expect(page.getByTestId("experiment-status")).toHaveText(/^All/);
  const table = await saved(page, () =>
    sheet.getByRole("button", { name: "Save as CSV" }).click(),
  );
  expect(parseCsv(table.content)[0]?.[0]).toBe("Scenario");
  const each = await saved(page, () =>
    sheet.getByRole("button", { name: "Save every run as CSV" }).click(),
  );
  expect(parseCsv(each.content)).toHaveLength(1 + 2 * 6);
  const report = await saved(page, () =>
    sheet.getByRole("button", { name: "Save a report" }).click(),
  );
  expect(report.name).toMatch(/report\.html$/);
  expect(report.content).not.toMatch(/<(script|img|link|iframe)/i);

  const other = await context.newPage();
  await other.setContent(report.content);
  await expect(other.getByRole("heading", { level: 1 })).toHaveText(
    all.model.name,
  );
  await expect(other.getByRole("img", { name: "The model" })).toBeVisible();
  for (const name of ["Comparison", "Tests", "Settings"]) {
    await expect(
      other.getByRole("heading", { name, exact: true }),
    ).toBeVisible();
  }
  if (process.env.SHOTS) {
    const path = `${process.env.SHOTS}/report.png`;
    await other.screenshot({ path, fullPage: true });
  }
});

for (const [name, finds, runs] of [
  ["Call centre", "Support team", 100],
  ["Production line", "Weld", 100],
  ["Warehouse", "Receiving dock", 80],
] as const) {
  test(`the template ${name} opens, runs and passes its tests`, async ({
    page,
  }) => {
    await page.goto("/");
    await page
      .getByRole("button", { name: `Open the template: ${name}` })
      .click();
    await expect(
      page.locator(".plate").filter({ hasText: finds }).first(),
    ).toBeVisible();
    if (process.env.SHOTS) {
      await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
    }
    await page.getByRole("button", { name: "Fast-forward" }).click();
    await expect(page.getByTestId("status")).toHaveText(/^Finished/);
    await page.keyboard.press("e");
    const sheet = page.getByRole("dialog", { name: "Experiment" });
    await sheet.getByRole("button", { name: "Run experiment" }).click();
    await expect(page.getByTestId("experiment-status")).toHaveText(
      `All ${runs} runs are done`,
    );
    const tests = sheet.getByRole("region", { name: "Tests" });
    await expect(tests.getByText("✓ As expected").first()).toBeVisible();
    await expect(tests.getByText("✕")).toHaveCount(0);
    if (process.env.SHOTS) {
      await page.screenshot({ path: `${process.env.SHOTS}/${name} tests.png` });
    }
  });
}
