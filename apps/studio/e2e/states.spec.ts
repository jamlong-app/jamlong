import { readFileSync } from "node:fs";
import { toHash } from "@jamlong/learn";
import type { Point } from "@jamlong/schema-types";
import { expect, type Locator, type Page, test } from "@playwright/test";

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
const dialog = (page: Page) => page.getByRole("dialog");
const button = (page: Page, name: string | RegExp) =>
  dialog(page).getByRole("button", { name, exact: true });
const field = (page: Page, name: string) =>
  dialog(page).getByLabel(name, { exact: true });
const details = (page: Page) =>
  page.getByRole("complementary", { name: "Details" }).first();
const state = (page: Page, name: string) =>
  dialog(page).getByLabel(`State ${name}`, { exact: true });
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) {
    await page.screenshot({ path: `${process.env.SHOTS}/st-${name}.png` });
  }
};
const results = (page: Page) =>
  page.getByRole("region", { name: "Results, output and runs" });

/** Runs to the end. Each run has an ID, so this never reads the one before. */
async function run(page: Page) {
  const id = results(page).locator(".run-name .code");
  const last = (await id.count()) > 0 ? await id.textContent() : "none";
  await page.getByRole("button", { name: "Fast-forward" }).click();
  await expect(page.getByTestId("status")).toHaveText(/^Finished/);
  await expect(id).not.toHaveText(last ?? "");
  return results(page).locator(".totals dl").textContent();
}

/** Drags with the mouse, from the middle of one place to another. */
async function drag(page: Page, from: Locator, to: Locator | Point) {
  const middle = async (it: Locator) => {
    const box = await it.boundingBox();
    if (!box) throw new Error("It is on the screen");
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };
  // This waits until the diagram stands still.
  await from.hover();
  const [a, b] = [await middle(from), "x" in to ? to : await middle(to)];
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 4 });
  await page.mouse.move(b.x, b.y, { steps: 4 });
  await page.mouse.up();
}
/** Goes to one of the lists in the Definitions tab. */
async function define(page: Page, list: string) {
  await page.getByRole("button", { name: "Definitions", exact: true }).click();
  const lists = page.getByRole("navigation", { name: "Definitions" });
  await lists.getByRole("button", { name: list }).click();
}
const toWork = (page: Page) =>
  page.getByRole("button", { name: "Workspace", exact: true }).click();
const dot = (page: Page, name: string) =>
  state(page, name).locator(".react-flow__handle.source");
const words = (page: Page, say: string) =>
  dialog(page).locator(".arrow-words").filter({ hasText: say });

test("a type gets states, and they count", async ({ page }) => {
  const [model, layout] = [
    read("fresh-fish", "model"),
    read("fresh-fish", "layout"),
  ];
  await page.goto(`/${toHash({ model, layout })}`);
  const wanted = await run(page);
  expect(wanted).toContain("finish in it");

  // The same model without states, which are made again by hand.
  const bare = structuredClone(model);
  delete bare.entityTypes.fish.states;
  delete bare.entityTypes.fish.start;
  delete bare.blocks.check.settings.state;
  const { states: _, ...floor } = layout;
  await page.goto("about:blank");
  await page.goto(`/${toHash({ model: bare, layout: floor })}`);
  await define(page, "Entity types");
  await details(page).getByRole("button", { name: "Add states" }).click();
  await expect(dialog(page)).toHaveAccessibleName("States of Fish");
  await shot(page, "empty");
  await button(page, "Add the first state").click();
  await field(page, "Name").fill("Cold");
  await dialog(page).getByRole("button", { name: "Blue" }).first().click();
  await expect(dialog(page)).toContainText("Entities begin in this state.");

  // An arrow to an empty place makes a new state there.
  const cold = await state(page, "Cold").boundingBox();
  if (!cold) throw new Error("It is there");
  const beside = { x: cold.x + 420, y: cold.y + cold.height / 2 };
  await drag(page, dot(page, "Cold"), beside);
  await expect(dialog(page)).toContainText("From Cold");
  await dialog(page).getByRole("button", { name: "Distribution" }).click();
  await page.getByRole("button", { name: "Between two" }).click();
  await field(page, "Minimum").fill("10 min");
  await field(page, "Maximum").fill("20 min");
  await expect(words(page, "after 10 to 20 min")).toBeVisible();
  await state(page, "State").click();
  await field(page, "Name").fill("Warm");
  await dialog(page).getByRole("button", { name: "Yellow" }).click();
  // A name that is taken is not used.
  await field(page, "Name").fill("Cold");
  await expect(dialog(page)).toContainText("Another state has this name.");
  await field(page, "Name").blur();
  await expect(field(page, "Name")).toHaveValue("Warm");

  await button(page, "Add a state").click();
  await field(page, "Name").fill("Spoiled");
  await dialog(page).getByRole("button", { name: "Orange" }).click();
  await button(page, "Show all").click();
  await shot(page, "three");
  await drag(page, dot(page, "Warm"), state(page, "Spoiled"));
  await expect(dialog(page)).toContainText("From Warm");
  await field(page, "Time").fill("20 min");
  await shot(page, "drawn");

  // Both good states go into a group.
  await state(page, "Cold").click();
  await button(page, "Put a group around it").click();
  await field(page, "Name").fill("Good");
  await state(page, "Warm").click();
  await field(page, "Inside").selectOption({ label: "Good" });
  await button(page, "Show all").click();
  await shot(page, "group");
  await button(page, "Done").click();
  await toWork(page);

  await page.locator(".plate").filter({ hasText: "Spoiled?" }).click();
  await details(page).getByLabel("State").selectOption({ label: "Spoiled" });
  // Each state draws its own random times, so these differ a little.
  const made = (await run(page)) ?? "";
  const same = /^.*Fish160 in [\d.]+ min/.exec(wanted ?? "")?.[0] ?? "none";
  expect(made).toContain(same);
  expect(made).toMatch(
    /Good1[78]\.\d min, 8\d% finish in itCold1.*Warm1.*Spoiled/,
  );
});

test("states move, and everything can be undone", async ({ page }) => {
  const [model, layout] = [
    read("fresh-fish", "model"),
    read("fresh-fish", "layout"),
  ];
  await page.goto(`/${toHash({ model, layout })}`);
  await define(page, "Entity types");
  await details(page).getByRole("button", { name: "4 states" }).click();
  await expect(state(page, "Good")).toBeVisible();
  // They stand where the file says: 390 from Warm to Spoiled, and 350 from Cold.
  const left = async (name: string) =>
    (await state(page, name).boundingBox())?.x ?? Number.NaN;
  const [cold, warm] = [await left("Cold"), await left("Warm")];
  const apart = ((await left("Spoiled")) - warm) / (warm - cold);
  expect(apart).toBeCloseTo(390 / 350, 1);
  const inside = field(page, "Inside");
  const undo = () => page.keyboard.press("Control+z");

  // Out of its group and back.
  await state(page, "Warm").click();
  await expect(inside).toHaveValue("good");
  const at = await state(page, "Warm").boundingBox();
  if (!at) throw new Error("It is there");
  const below = { x: at.x + at.width / 2, y: at.y + 220 };
  await drag(page, state(page, "Warm").getByText("Warm"), below);
  await expect(inside).toHaveValue("");
  await shot(page, "out");
  await undo();
  await expect(inside).toHaveValue("good");
  await drag(page, state(page, "Spoiled").getByText("Spoiled"), {
    x: at.x - 30,
    y: at.y + 10,
  });
  await expect(field(page, "Name")).toHaveValue("Spoiled");
  await expect(inside).toHaveValue("good");
  await undo();
  await expect(inside).toHaveValue("");

  // Delete takes the arrows with it, and what named the state forgets it.
  await state(page, "Spoiled").click();
  await page.keyboard.press("Delete");
  await expect(state(page, "Spoiled")).toHaveCount(0);
  await expect(words(page, "after 20 min")).toHaveCount(0);
  await undo();
  await expect(state(page, "Spoiled")).toBeVisible();
  await words(page, "after 20 min").click();
  await expect(dialog(page)).toContainText("From Warm");
  await page.keyboard.press("Delete");
  await expect(words(page, "after 20 min")).toHaveCount(0);
  // Something is wrong now, and one click leads there.
  await expect(dialog(page)).toContainText("No arrow leads to Spoiled");
  await undo();
  await expect(dialog(page)).not.toContainText("No arrow leads to Spoiled");
});

test("steps in a state change the order in the line", async ({ page }) => {
  const [model, layout] = [
    read("fresh-fish", "model"),
    read("fresh-fish", "layout"),
  ];
  const first = read("fresh-fish-warm-first", "model");
  await page.goto(`/${toHash({ model: first, layout })}`);
  const wanted = await run(page);
  model.blocks.packing.settings.order = "rushFirst";
  await page.goto("about:blank");
  await page.goto(`/${toHash({ model, layout })}`);
  await define(page, "Entity types");
  await details(page).getByRole("button", { name: "4 states" }).click();
  await state(page, "Warm").click();

  await button(page, "Coming in: Add steps").click();
  await expect(dialog(page)).toHaveAccessibleName("Comes into Warm");
  await button(page, "Add a step: Comes into Warm").click();
  await shot(page, "steps");
  await expect(button(page, /^Wait/)).toHaveCount(0);
  await button(page, /^Set a value/).click();
  await button(page, "Validate").click();
  await expect(page.getByTestId("logic-check")).toContainText("No problems");
  await button(page, "Apply").click();
  // Back to where it was opened.
  await expect(dialog(page)).toHaveAccessibleName("States of Fish");
  await expect(button(page, "Coming in: 1 step")).toBeVisible();
  await button(page, "Leaving: Add steps").click();
  await button(page, "Lua script").click();
  await dialog(page)
    .locator(".cm-content")
    .fill("entity.high_priority = false");
  await shot(page, "script");
  await button(page, "Apply").click();
  await expect(button(page, "Leaving: Lua script")).toBeVisible();
  await button(page, "Done").click();
  await toWork(page);
  expect(await run(page)).toBe(wanted);
});

test("a run shows where orders are, and stops at a state", async ({ page }) => {
  const [model, layout] = [
    read("fresh-fish", "model"),
    read("fresh-fish", "layout"),
  ];
  await page.goto(`/${toHash({ model, layout })}`);
  await define(page, "Entity types");
  await details(page).getByRole("button", { name: "4 states" }).click();
  await state(page, "Spoiled").click();
  await field(page, "Stop the run when an entity comes here").check();
  await button(page, "Fast-forward").click();
  await expect(page.getByTestId("now-spoiled")).toHaveText("1");
  await expect(words(page, "after 20 min")).toContainText("×1");
  await shot(page, "stopped");
  await button(page, "Done").click();
  await toWork(page);
  // The order that stopped it is the one to look at.
  const order = page.getByRole("complementary", { name: "Details" });
  await expect(order).toContainText("Spoiled");
  await expect(order).toContainText("is now Warm");
  await shot(page, "followed");
  await order.getByRole("button", { name: "Show in the output" }).click();
  await expect(page.getByRole("log")).toContainText("is now Spoiled");
});

test("a message takes an order to another state", async ({ page }) => {
  const [model, layout] = [
    read("fresh-fish", "model"),
    read("fresh-fish", "layout"),
  ];
  await page.goto(`/${toHash({ model, layout })}`);
  await define(page, "Entity types");
  await details(page).getByRole("button", { name: "4 states" }).click();
  await state(page, "Warm").click();
  await field(page, "Add one to").selectOption({ label: "Cold" });
  await field(page, "When").selectOption({ label: "When a message comes" });
  await field(page, "Message").fill("cooled");
  await expect(words(page, "“cooled”")).toBeVisible();
  await field(page, "Only if a condition is true").check();
  await field(page, "Ask about").selectOption({ label: "Age" });
  await field(page, "Value").fill("30 min");
  await field(page, "Is").selectOption({ label: "less than" });
  await expect(words(page, "“cooled”, if age less than 30 min")).toBeVisible();
  await shot(page, "message");
  await button(page, "Done").click();
  await toWork(page);

  await page.locator(".plate").filter({ hasText: "Pack in ice" }).click();
  await page.keyboard.press("l");
  await button(page, "Add a step: When the entity arrives").click();
  await button(page, /^Send a message/).click();
  await expect(field(page, "Message")).toHaveValue("cooled");
  await button(page, "Add a step: after Send “cooled”").click();
  await button(page, /^Decision/).click();
  await field(page, "Ask about").selectOption({ label: "State" });
  await expect(field(page, "Value")).toHaveValue("Cold");
  await shot(page, "sends");
  await button(page, "Apply").click();
  // A state with another name is still the same one.
  await define(page, "Entity types");
  await details(page).getByRole("button", { name: "4 states" }).click();
  await state(page, "Cold").click();
  await field(page, "Name").fill("Fresh");
  await button(page, "Done").click();
  await toWork(page);
  await page.locator(".plate").filter({ hasText: "Pack in ice" }).click();
  await page.keyboard.press("l");
  await expect(dialog(page)).toContainText("State exactly Fresh?");
});
