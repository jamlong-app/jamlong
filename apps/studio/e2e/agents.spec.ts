// Agents: a population that is made by hand, and what it shows while it runs.
import { readFileSync } from "node:fs";
import { toHash } from "@jamlong/learn";
import type { ModelDocument } from "@jamlong/schema-types";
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

const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) {
    await page.screenshot({ path: `${process.env.SHOTS}/ag-${name}.png` });
  }
};
const details = (page: Page) =>
  page.getByRole("complementary", { name: "Details" }).first();
const dialog = (page: Page) => page.getByRole("dialog");
const field = (page: Page, name: string) =>
  dialog(page).getByLabel(name, { exact: true });
const button = (page: Page, name: string) =>
  dialog(page).getByRole("button", { name, exact: true });
const state = (page: Page, name: string) =>
  dialog(page).getByLabel(`State ${name}`, { exact: true });
const finish = async (page: Page) => {
  await page.getByRole("button", { name: "Fast-forward" }).click();
  await expect(page.getByTestId("status")).toHaveText(/Computed/);
};
const totals = (page: Page) =>
  page
    .getByRole("region", { name: "Results, output and runs" })
    .locator(".totals dl");

const layout = (kind = "population") => ({
  ...{ schemaVersion: 1 as const, connections: {} },
  blocks: kind ? { town: { x: 0, y: 0, width: 14, length: 8 } } : {},
});
const minutes = (value: number) => ({
  ...{ from: "constant" as const, value: { value, unit: "min" as const } },
});
const run = { start: "08:00", stop: "12:00" };

/** People who tell each other news. */
const town = (settings: object): ModelDocument =>
  ({
    ...{ schemaVersion: 1, name: "Town", run, connections: {} },
    entityTypes: {
      person: {
        ...{ name: "Person", color: "#2b6cab", start: "new" },
        states: {
          new: {
            name: "New",
            arrows: [{ to: "knows", when: { kind: "message", text: "news" } }],
          },
          knows: {
            ...{ name: "Knows", color: "#c8582b" },
            arrows: [
              {
                ...{ to: "knows", stay: true },
                when: { kind: "chance", hourly: "4" },
                steps: {
                  steps: [{ do: "message", text: "news", to: "contact" }],
                },
              },
              { to: "tired", when: { kind: "after", time: minutes(40) } },
            ],
          },
          tired: { name: "Tired", color: "#38804a" },
        },
      },
    },
    blocks: {
      town: {
        name: "Town",
        settings: {
          ...{ kind: "population", entityType: "person", count: 200 },
          ...{ others: 3, otherState: "knows", ...settings },
        },
      },
    },
  }) as unknown as ModelDocument;
const open = async (page: Page, model: ModelDocument) => {
  await page.goto(`/${toHash({ model, layout: layout() } as never)}`);
  await expect(page.locator(".plate").first()).toBeVisible();
};

test("an epidemic is made without a script", async ({ page }) => {
  const empty = { schemaVersion: 1, name: "Town", run };
  const model = { ...empty, blocks: {}, connections: {} };
  await page.goto(`/${toHash({ model, layout: layout("") } as never)}`);
  await page
    .getByRole("complementary", { name: "Objects" })
    .getByRole("button", { name: "Population", exact: true })
    .click();
  // It has a type at once, so it runs.
  const form = details(page);
  await expect(form.getByLabel("Of type")).toHaveValue(/.+/);
  await form.getByLabel("How many", { exact: true }).fill("300");
  await form
    .getByLabel("They", { exact: true })
    .selectOption({ label: "Walk around" });
  await form.getByRole("button", { name: "Add states" }).click();
  await expect(dialog(page)).toHaveAccessibleName("States of Person");
  await expect(dialog(page)).toContainText("Every agent of this type");
  await button(page, "Add the first state").click();
  await field(page, "Name").fill("Healthy");
  await button(page, "Add a state").click();
  await field(page, "Name").fill("Ill");
  await button(page, "Add a state").click();
  await field(page, "Name").fill("Immune");

  // The ill ones tell somebody near them, and stay ill.
  await state(page, "Healthy").click();
  await field(page, "Add one to").selectOption({ label: "Ill" });
  await field(page, "When").selectOption({ label: "When a message comes" });
  await field(page, "Message").fill("cough");
  await state(page, "Ill").click();
  await field(page, "Add one to").selectOption({
    label: "Itself, to begin again",
  });
  await field(page, "When").selectOption({ label: "By chance" });
  await field(page, "Times per hour").fill("10");
  await field(page, "Only do the steps, and stay in this state").check();
  await button(page, "On the way: Add steps").click();
  await page.getByRole("button", { name: /^Add a step/ }).click();
  await shot(page, "steps");
  await button(
    page,
    "Send a message Tells something, for the arrows between states",
  ).click();
  await expect(field(page, "To")).toHaveValue("contact");
  await expect(dialog(page)).toContainText("Tell a contact “cough”");
  await button(page, "Apply").click();
  await state(page, "Ill").click();
  await field(page, "Add one to").selectOption({ label: "Immune" });
  await field(page, "Time").fill("30 min");
  await field(page, "Time").press("Enter");
  await shot(page, "states");
  await button(page, "Done").click();

  await form.getByLabel("Begin elsewhere").fill("3");
  await form.getByLabel("Begin elsewhere").press("Enter");
  await form.getByLabel("In the state").selectOption({ label: "Ill" });
  await shot(page, "form");
  await finish(page);
  await expect(page.locator(".plate")).toContainText("Agents 300");
  await expect(totals(page)).toContainText("300 agents");
  await expect(totals(page)).toContainText(/Ill\d+ at most, \d+ at the end/);
  await expect(details(page)).toContainText("Immune");
  await shot(page, "end");
});

test("agents move and change on the floor", async ({ page }) => {
  await open(page, town({ moves: "wander", reach: { value: 4, unit: "m" } }));
  await page.locator(".plate").click();
  await page.locator("[data-tour=run]").click();
  await expect(page.getByTestId("status")).toHaveText(/^Running/);
  await page.waitForTimeout(1500);
  await shot(page, "walk");
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  // One of them is followed by a click on it.
  const plate = await page.locator(".plate").boundingBox();
  if (!plate) throw new Error("It is on the screen");
  const heading = details(page).getByRole("heading", { name: /^Agent \d+/ });
  for (let i = 0; i < 40 && (await heading.count()) === 0; i++) {
    const [across, up] = [((i * 37) % 200) - 60, 40 + ((i * 23) % 160)];
    await page.mouse.click(plate.x + plate.width / 2 + across, plate.y - up);
  }
  await expect(heading).toBeVisible();
  await expect(details(page)).toContainText(/In (New|Knows|Town)/);
  await expect(details(page)).toContainText(/Agent \d+ begins/);
  await shot(page, "followed");
  await finish(page);
  await page.getByRole("button", { name: "Output", exact: true }).click();
  await expect(page.getByRole("log", { name: "Output" })).toContainText(
    /Agent \d+ is now Tired/,
  );
});

test("fixed links and cells are drawn", async ({ page }) => {
  await open(page, town({ contacts: "smallWorld", placed: "circle" }));
  await finish(page);
  await shot(page, "network");
  await page.goto("about:blank");
  await open(page, town({ space: "grid", columns: 25, rows: 15 }));
  await finish(page);
  await shot(page, "grid");
  await page.getByRole("button", { name: "3D", exact: true }).click();
  await page.waitForTimeout(300);
  await shot(page, "grid-3d");
});

test("an experiment compares populations, and its report shows them", async ({
  page,
  context,
}) => {
  const experiments = {
    ...{ schemaVersion: 1, replications: 6, seed: 42 },
    factors: [{ id: "f1", block: "town", key: "others" }],
    scenarios: [{ id: "s1", name: "Many know", values: { f1: 60 } }],
  };
  const model = town({ moves: "wander", reach: { value: 4, unit: "m" } });
  const all = { model, layout: layout(), experiments };
  await page.goto(`/${toHash(all as never)}`);
  await expect(page.locator(".plate").first()).toBeVisible();
  await page.keyboard.press("e");
  const sheet = page.getByRole("dialog", { name: "Experiment" });
  await sheet.getByRole("button", { name: "Run experiment" }).click();
  await expect(page.getByTestId("experiment-status")).toHaveText(/^All/);
  await shot(page, "experiment");
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    sheet.getByRole("button", { name: "Save a report" }).click(),
  ]);
  const other = await context.newPage();
  await other.setContent(readFileSync(await file.path(), "utf8"));
  await expect(other.getByRole("img", { name: "The model" })).toBeVisible();
  await expect(other.locator("body")).toContainText("Tired: in it at the end");
  await expect(other.locator("body")).toContainText("Many know");
  // Nothing here is an order.
  await expect(other.locator("body")).not.toContainText("Orders finished");
  if (process.env.SHOTS) {
    const path = `${process.env.SHOTS}/ag-report.png`;
    await other.screenshot({ path, fullPage: true });
  }
});
