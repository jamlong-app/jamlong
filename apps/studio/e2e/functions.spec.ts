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

const folder = new URL("../../../examples/pack-time/", import.meta.url);
const read = (file: string) =>
  JSON.parse(readFileSync(new URL(`${file}.json`, folder), "utf8"));
const dialog = (page: Page) => page.getByRole("dialog");
const button = (page: Page, name: string | RegExp) =>
  dialog(page).getByRole("button", { name, exact: true });
const field = (page: Page, name: string) =>
  dialog(page).getByLabel(name, { exact: true });
const details = (page: Page) =>
  page.getByRole("complementary", { name: "Details" });
const plate = (page: Page, name: string) =>
  page.locator(".plate").filter({ hasText: name });
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) {
    await page.screenshot({ path: `${process.env.SHOTS}/fn-${name}.png` });
  }
};
const results = (page: Page) =>
  page.getByRole("region", { name: "Results, output and runs" });

/** Goes to one of the lists in the Definitions tab. */
async function define(page: Page, list: string) {
  await page.getByRole("button", { name: "Definitions", exact: true }).click();
  const lists = page.getByRole("navigation", { name: "Definitions" });
  await lists.getByRole("button", { name: list }).click();
}
const toWork = (page: Page) =>
  page.getByRole("button", { name: "Workspace", exact: true }).click();

/** Runs to the end. Each run has an ID, so this never reads the one before. */
async function run(page: Page) {
  const id = results(page).locator(".run-name .code");
  const last = (await id.count()) > 0 ? await id.textContent() : "none";
  await page.getByRole("button", { name: "Fast-forward" }).click();
  await expect(page.getByTestId("status")).toHaveText(/^Finished/);
  await expect(id).not.toHaveText(last ?? "");
  return results(page).locator(".totals dl").textContent();
}

test("one function gives both tables their times", async ({ page }) => {
  const [model, layout] = [read("model"), read("layout")];
  await page.goto(`/${toHash({ model, layout })}`);
  const wanted = await run(page);

  // The same model without its logic, which is made again by hand.
  const { functions: _, ...bare } = structuredClone(model);
  for (const id of ["near", "far"]) delete bare.blocks[id].logic;
  await page.goto("about:blank");
  await page.goto(`/${toHash({ model: bare, layout })}`);
  expect(await run(page)).not.toBe(wanted);

  await define(page, "Functions");
  await page.getByRole("button", { name: "Add a function" }).click();
  await expect(details(page)).toContainText("my_function");
  await details(page).getByRole("button", { name: "Edit logic" }).click();
  await expect(dialog(page)).toHaveAccessibleName("Function my_function");
  await field(page, "Name").fill("pack_time");
  await field(page, "Arguments").fill("lines");
  await field(page, "What it is for").fill(
    "How long it takes to pack an order",
  );
  await expect(dialog(page)).toHaveAccessibleName("Function pack_time");
  await shot(page, "new");
  await button(page, "Add a step: Inside the function").click();
  await shot(page, "picker");
  await expect(button(page, /^Wait/)).toHaveCount(0);
  // There is no other function yet.
  await expect(button(page, /^Use a function/)).toHaveCount(0);
  await button(page, /^Decision/).click();
  await button(
    page,
    "Add a step: High priority? first on the Yes side",
  ).click();
  await button(page, /^Give a value back/).click();
  await field(page, "Formula").fill("(60 + 20 * lines) / 2");
  // It gives something back from the beginning.
  await button(page, "Give 0 back").click();
  await field(page, "Formula").fill("60 + 20 * lines");
  await shot(page, "drawn");
  // Nothing comes after the end of a function.
  await expect(button(page, /^Add a step: after Give/)).toHaveCount(0);
  await button(page, "Validate").click();
  await expect(page.getByTestId("logic-check")).toContainText("No problems");
  await button(page, "Apply").click();
  await expect(details(page)).toContainText("Nothing yet.");
  await toWork(page);

  await plate(page, "Near table").click();
  await page.keyboard.press("l");
  await button(page, "Add a step: Before processing starts").click();
  await button(page, /^Set a value/).click();
  await field(page, "Change").selectOption({ label: "Processing time" });
  await field(page, "How").selectOption({ label: "A function" });
  await field(page, "lines").fill("entity.lines");
  await shot(page, "use");
  const use = "Processing time = pack_time(entity.lines)";
  await expect(button(page, use)).toBeVisible();
  // The other table gets it as a script.
  await button(page, "Lua script").click();
  const code = dialog(page).locator(".cm-content");
  await expect(code).toContainText("pack_time(entity.lines)");
  const written = (await code.locator(".cm-line").allTextContents()).join("\n");
  expect(written).toContain("entity.work_time = pack_time(entity.lines)");
  await button(page, "Process diagram").click();
  await button(page, "Apply").click();
  await plate(page, "Far table").click();
  await page.keyboard.press("l");
  await button(page, "Lua script").click();
  await code.fill(written);
  await shot(page, "block-script");
  await button(page, "Apply").click();
  expect(await run(page)).toBe(wanted);

  // As a script, the function does the same. Whoever uses it knows its new name.
  await define(page, "Functions");
  const users = details(page).getByRole("region", { name: "Used by" });
  await expect(users.getByRole("button", { name: /table/ })).toHaveCount(2);
  await shot(page, "list");
  await details(page).getByRole("button", { name: "Edit logic" }).click();
  await button(page, "Lua script").click();
  await expect(code).toContainText("return (60 + 20 * lines) / 2");
  await shot(page, "script");
  await field(page, "Name").fill("time_to_pack");
  await button(page, "Apply").click();
  await expect(details(page).getByLabel("In a formula").last()).toHaveValue(
    "time_to_pack(lines)",
  );
  await users.getByRole("button", { name: "Near table" }).click();
  await expect(details(page)).toContainText("Near table");
  expect(await run(page)).toBe(wanted);
});

test("a problem in a function opens the function", async ({ page }) => {
  const [model, layout] = [read("model"), read("layout")];
  model.functions.packTime.logic = { script: "\nreturn lines * nothing" };
  await page.goto(`/${toHash({ model, layout })}`);
  // It is checked at once, without a run.
  const say = "nothing is not known here";
  await expect(page.locator(".centre")).toContainText(say);
  await shot(page, "cannot-run");
  await page.getByRole("button", { name: "Show", exact: true }).click();
  await expect(dialog(page)).toHaveAccessibleName("Function pack_time");
  await expect(dialog(page).getByRole("listitem")).toContainText("Line 2");
  await shot(page, "problem");
  // A name that is no name does not get into the model.
  await field(page, "Name").fill("pack time");
  await button(page, "Apply").click();
  await expect(dialog(page).getByRole("alert")).toBeVisible();
  await shot(page, "wrong-name");
});

test("the time of the logic, object by object", async ({ page }) => {
  await page.goto(
    `/${toHash({ model: read("model"), layout: read("layout") })}`,
  );
  const menu = page.getByRole("menubar");
  await menu.getByRole("button", { name: "Run" }).click();
  await page.getByRole("menuitem", { name: "Time of the logic…" }).click();
  await expect(dialog(page).getByRole("row")).toHaveCount(3);
  await expect(dialog(page).getByRole("status")).toContainText("One run took");
  await shot(page, "timing");
  await button(page, "Measure again").click();
  await expect(dialog(page).getByRole("row")).toHaveCount(3);
  await button(page, "Near table").click();
  await expect(dialog(page)).toHaveAccessibleName("Logic of Near table");
});
