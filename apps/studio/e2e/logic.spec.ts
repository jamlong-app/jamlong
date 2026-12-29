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

const examples = new URL("../../../examples/", import.meta.url);
const read = (name: string, file: string) =>
  JSON.parse(readFileSync(new URL(`${name}/${file}.json`, examples), "utf8"));
const open = (page: Page, name: string, without?: string) => {
  const [model, layout] = [read(name, "model"), read(name, "layout")];
  if (without) delete model.blocks[without].logic;
  return page.goto(`/${toHash({ model, layout })}`);
};
const plate = (page: Page, name: string) =>
  page.locator(".plate").filter({ hasText: name });
const editor = (page: Page) => page.getByRole("dialog");
const button = (page: Page, name: string | RegExp) =>
  editor(page).getByRole("button", { name, exact: true });
const check = (page: Page) => page.getByTestId("logic-check");
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) {
    await page.screenshot({ path: `${process.env.SHOTS}/logic-${name}.png` });
  }
};
const results = (page: Page) =>
  page.getByRole("region", { name: "Results, output and runs" });

test("rush orders to the shortest line, the others to the nearest", async ({
  page,
}) => {
  // On a lower floor, the name of the order check waits for a closer look.
  await page.setViewportSize({ width: 1280, height: 752 });
  await open(page, "rush-orders", "check");
  // Each run has an ID of its own, so this never reads the one before.
  const id = results(page).locator(".run-name .code");
  let last = "none";
  const run = async () => {
    await page.getByRole("button", { name: "Fast-forward" }).click();
    await expect(page.getByTestId("status")).toHaveText(/^Finished/);
    await expect(id).not.toHaveText(last);
    last = (await id.textContent()) ?? "";
    return results(page).locator(".totals dl").textContent();
  };
  const before = await run();
  await plate(page, "Check the order").click();
  await page.keyboard.press("l");
  await expect(editor(page)).toHaveAccessibleName("Logic of Check the order");
  await shot(page, "empty");

  // Not one letter is typed.
  await button(page, "Add a step: After processing ends").click();
  await shot(page, "picker");
  await button(page, /^Decision/).click();
  await button(
    page,
    "Add a step: High priority? first on the Yes side",
  ).click();
  await button(page, /^Send to an exit/).click();
  await button(page, "Add a step: High priority? first on the No side").click();
  await button(page, /^Send to an exit/).click();
  await editor(page)
    .getByLabel("Send to", { exact: true })
    .selectOption({ label: "Nearest object" });
  await button(page, "Validate").click();
  await expect(check(page)).toContainText(
    /No problems found\. Tried on 8\.0 h, \d+ entities completed\./,
  );
  await expect(page.getByTestId("branch-1-yes")).toHaveText(/^Yes \d+$/);
  await shot(page, "diagram");
  await button(page, "Apply").click();
  await expect(editor(page)).toHaveCount(0);
  const details = page.getByRole("complementary", { name: "Details" });
  await expect(details).toContainText("3 added steps");
  const drawn = await run();
  expect(drawn).not.toBe(before);

  // It is saved, and opens as the same diagram.
  await page.waitForTimeout(500);
  await page.reload();
  await plate(page, "Check the order").click();
  await details.getByRole("button", { name: "Edit logic" }).click();
  await expect(button(page, "Send to the nearest object")).toBeVisible();

  // The script does the same, and becomes the same diagram again.
  await button(page, "Lua script").click();
  await expect(editor(page).locator(".cm-content")).toContainText(
    'send_to("shortest")',
  );
  await shot(page, "script");
  await button(page, "Apply").click();
  await expect(details).toContainText("Lua script");
  expect(await run()).toBe(drawn);
  await page.keyboard.press("l");
  await button(page, "Process diagram").click();
  await expect(button(page, "Send to the shortest queue")).toBeVisible();
  await button(page, "Send to the shortest queue").click();
  await button(page, "Delete step").click();
  await button(page, "Apply").click();
  await expect(details).toContainText("2 added steps");

  // Each Apply is one step to undo.
  await page.keyboard.press("Control+z");
  await expect(details).toContainText("Lua script");
  await page.keyboard.press("Control+z");
  await expect(details).toContainText("3 added steps");
});

test("problems name the step and the line", async ({ page }) => {
  await open(page, "rush-line");
  await plate(page, "Packing").click();
  await page.keyboard.press("l");
  await button(page, "Add a step: Before processing starts").click();
  await button(page, /^Set a value/).click();
  await editor(page)
    .getByLabel("Change")
    .selectOption({ label: "Processing time" });
  await editor(page).getByLabel("Value").fill("5 min");
  await expect(button(page, "Processing time = 5 min")).toBeVisible();
  await editor(page).getByLabel("Value").fill("entity.size");
  await button(page, "Apply").click();
  const problem = editor(page).getByRole("listitem");
  await expect(problem).toHaveText(/Step 1.*There is no entity\.size/);
  await shot(page, "problem");
  // An accident does not lose the work.
  await page.keyboard.press("Escape");
  await expect(check(page)).toContainText("not applied yet");

  await button(page, "Lua script").click();
  const code = editor(page).locator(".cm-content");
  await expect(problem).toHaveText(/Line 7.*There is no entity\.size/);
  await problem.getByRole("button").click();
  await page.keyboard.press("End");
  for (let i = 0; i < 4; i++) await page.keyboard.press("Backspace");
  // The names that are known are offered.
  await page.keyboard.type("wor");
  await expect(
    page.getByRole("option", { name: "entity.work_time" }),
  ).toBeVisible();
  await shot(page, "completion");
  // The editor ignores Enter just after the list opened, against accidents.
  await page.waitForTimeout(200);
  await page.keyboard.press("Enter");
  await expect(code).toContainText("entity.work_time = entity.work_time");
  await expect(problem).toHaveCount(0);
  await page.keyboard.press("End");
  await page.keyboard.type("\nfor i = 1, 3 do count('Loops') end -- mine");
  await button(page, "Process diagram").click();
  await expect(check(page)).toContainText("This stays a script");
  await button(page, "Validate").click();
  await expect(check(page)).toContainText("No problems found");
  await button(page, "Cancel").click();
  await expect(editor(page)).toHaveCount(0);
  const details = page.getByRole("complementary", { name: "Details" });
  await expect(details).toContainText("Standard");
});

test("a process flow takes packers, waits and writes", async ({ page }) => {
  await open(page, "packers-flow");
  await plate(page, "Packing").click();
  await page.keyboard.press("l");
  await expect(button(page, "Seize 1 from Packers")).toBeVisible();
  await button(page, "Lua script").click();
  await expect(check(page)).toContainText("This stays a diagram");
  await button(page, "Add a step: after Seize 1 from Packers").click();
  await button(page, /^Write a line/).click();
  await editor(page).getByLabel("Text").fill("A packer begins");
  await button(page, "Apply").click();
  await page.getByRole("button", { name: "Fast-forward" }).click();
  await expect(results(page)).toContainText(/Packed again\s*\d+/);
  await expect(results(page)).toContainText(/Time at packing\s*\d+, average/);
  await shot(page, "results");
  await results(page)
    .getByRole("button", { name: "Output", exact: true })
    .click();
  await results(page).getByLabel("Search the output").fill("packer begins");
  await expect(results(page).getByRole("log")).toContainText("A packer begins");
  await shot(page, "output");
  // In the run, the diagram has the counts of both sides.
  await page.keyboard.press("Escape");
  await plate(page, "Packing").click();
  await page.keyboard.press("l");
  await expect(page.getByTestId("branch-4-yes")).toHaveText(/^Yes \d+$/);
});
