import { readFile } from "node:fs/promises";
import { toHash } from "@jamlong/learn";
import { expect, type Page, test } from "@playwright/test";

const errors: string[] = [];
test.beforeEach(async ({ page }) => {
  errors.length = 0;
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.goto("/");
});
test.afterEach(() => expect(errors).toEqual([]));

const tabs = (page: Page) =>
  page.getByRole("tablist", { name: "Open models" }).getByRole("tab");
const front = (page: Page) =>
  page
    .getByRole("tablist", { name: "Open models" })
    .getByRole("tab", { selected: true });
const plates = (page: Page) => page.locator(".plate");
const question = (page: Page) => page.getByRole("alertdialog");
const menu = async (page: Page, name: string, item: string | RegExp) => {
  await page.locator(`[data-menu=${name}]`).click();
  await page.getByRole("menuitem", { name: item }).click();
};
const starter = (page: Page) => menu(page, "file", "Open the starter model");
const rename = async (page: Page, from: string, to: string) => {
  await page.locator(".plate").filter({ hasText: from }).click();
  await page.keyboard.press("F2");
  await page.keyboard.type(to);
  await page.keyboard.press("Enter");
  await expect(plates(page).filter({ hasText: to })).toBeVisible();
};

test("each model has a tab with its own selection, undo steps and view", async ({
  page,
}) => {
  await expect(tabs(page)).toHaveText(["New model"]);
  // A new model that nobody touched gives its place away.
  await starter(page);
  await expect(tabs(page)).toHaveText(["Single server"]);
  await rename(page, "Packing", "Boxing");
  await expect(front(page)).toHaveAccessibleName(/has unsaved changes/);

  await page.getByRole("button", { name: "New model" }).click();
  await expect(tabs(page)).toHaveText(["Single server", "New model"]);
  await expect(plates(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Undo" })).toBeDisabled();
  await starter(page);
  await expect(tabs(page)).toHaveText(["Single server", "Single server (2)"]);
  await page.getByRole("button", { name: "Zoom in" }).click();
  const box = () => plates(page).first().boundingBox();
  const near = await box();

  // The two have the same IDs, and still nothing gets mixed up.
  await tabs(page).first().click();
  await expect(plates(page).filter({ hasText: "Boxing" })).toBeVisible();
  await expect(
    page.getByRole("complementary", { name: "Details" }),
  ).toContainText("Service");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(plates(page).filter({ hasText: "Packing" })).toBeVisible();
  // As it was opened, so nothing is unsaved.
  await expect(front(page)).toHaveAccessibleName("Single server");

  // The button that has the focus is disabled now, and takes no keys.
  await front(page).click();
  await page.keyboard.press("]");
  await expect(front(page)).toHaveText("Single server (2)");
  expect(await box()).toEqual(near);
  await page.keyboard.press("[");
  await expect(front(page)).toHaveAccessibleName("Single server");
  await menu(page, "view", "Next model");
  await expect(front(page)).toHaveText("Single server (2)");

  // With the keyboard, on the tabs themselves.
  await front(page).focus();
  await page.keyboard.press("ArrowLeft");
  await expect(front(page)).toHaveAccessibleName("Single server");
  await expect(front(page)).toBeFocused();
  await page.keyboard.press("Delete");
  await expect(tabs(page)).toHaveCount(1);
  await expect(plates(page)).toHaveCount(3);
});

test("asks before unsaved changes are lost", async ({ page }) => {
  await starter(page);
  await rename(page, "Packing", "Boxing");
  await starter(page);

  // Nothing changed in this one, so nobody is asked.
  await page.getByRole("button", { name: "Close Single server (2)" }).click();
  await expect(tabs(page)).toHaveCount(1);
  await menu(page, "file", "New model");

  await page
    .getByRole("button", { name: "Close Single server", exact: true })
    .click();
  await expect(question(page)).toContainText(
    "Save “Single server” before closing it?",
  );
  await expect(question(page)).toContainText("It is not in a file yet.");
  // It came in front, so that people see what they are asked about.
  await expect(front(page)).toHaveText("Single server");
  await expect(
    page.getByRole("button", { name: "Save and close" }),
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(question(page)).toHaveCount(0);
  await expect(tabs(page)).toHaveCount(2);

  await menu(page, "file", /^Close$/);
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(tabs(page)).toHaveCount(2);

  await menu(page, "file", /^Close$/);
  const download = page.waitForEvent("download");
  await page.keyboard.press("Enter");
  expect((await download).suggestedFilename()).toBe("Single server.jamlong");
  await expect(tabs(page)).toHaveText(["New model"]);

  // Closing the last one leaves a new one, also without saving.
  await page.getByRole("button", { name: "Add a Source" }).click();
  await front(page).click({ button: "middle" });
  await page.getByRole("button", { name: "Close without saving" }).click();
  await expect(tabs(page)).toHaveText(["New model"]);
  await expect(plates(page)).toHaveCount(0);
});

test("opens several files, and knows which have changes", async ({ page }) => {
  await starter(page);
  await rename(page, "Packing", "Boxing");
  const saving = page.waitForEvent("download");
  await page.keyboard.press("Control+s");
  const path = await (await saving).path();
  await expect(front(page)).toHaveAccessibleName("Single server, saved");
  await rename(page, "Boxing", "Wrapping");
  await expect(front(page)).toHaveAccessibleName(/has unsaved changes/);

  const buffer = await readFile(path);
  const file = (name: string, data: Buffer) => ({
    ...{ name, buffer: data, mimeType: "application/zip" },
  });
  const choosing = page.waitForEvent("filechooser");
  await page.keyboard.press("Control+o");
  await (await choosing).setFiles([
    file("a.jamlong", buffer),
    file("b.jamlong", Buffer.from("nothing")),
    file("c.jamlong", buffer),
  ]);
  await expect(tabs(page)).toHaveCount(3);
  await expect(
    page.getByText("b.jamlong: This file is not a Jamlong model."),
  ).toBeVisible();
  await expect(front(page)).toHaveAccessibleName("Single server (3), saved");
  await expect(plates(page).filter({ hasText: "Boxing" })).toBeVisible();
  await tabs(page).first().click();
  await expect(plates(page).filter({ hasText: "Wrapping" })).toBeVisible();
  await menu(page, "file", /^Close$/);
  await expect(question(page)).toContainText("not in its file");
});

test("every open model is there again after the window was closed", async ({
  page,
}) => {
  await starter(page);
  await rename(page, "Packing", "Boxing");
  await menu(page, "file", "Open the template: Call centre");
  await expect(tabs(page)).toHaveCount(2);
  await menu(page, "file", "Open the starter model");
  await tabs(page).nth(1).click();
  const names = await tabs(page).allTextContents();
  await page.reload();

  await expect(tabs(page)).toHaveText(names);
  await expect(tabs(page).nth(1)).toHaveAttribute("aria-selected", "true");
  await expect(plates(page).first()).toBeInViewport();
  await expect(tabs(page).first()).toHaveAccessibleName(/unsaved changes/);
  await expect(tabs(page).nth(2)).toHaveAccessibleName("Single server (2)");
  await tabs(page).first().click();
  await expect(plates(page).filter({ hasText: "Boxing" })).toBeInViewport();

  // Without its tab, it is kept no longer.
  await menu(page, "file", /^Close$/);
  await page.getByRole("button", { name: "Close without saving" }).click();
  await page.reload();
  await expect(tabs(page)).toHaveCount(2);
  const kept = await page.evaluate(
    () =>
      Object.keys(localStorage).filter((it) => it.startsWith("jamlong.model."))
        .length,
  );
  expect(kept).toBe(2);
});

test("takes over the one model of earlier versions, as unsaved", async ({
  page,
}) => {
  await starter(page);
  await page.waitForTimeout(500);
  const model = await page.evaluate(() => {
    const key = Object.keys(localStorage).find((it) =>
      it.startsWith("jamlong.model."),
    );
    return localStorage.getItem(key ?? "") ?? "";
  });
  await page.addInitScript((model) => {
    if (sessionStorage.getItem("isOld")) return;
    sessionStorage.setItem("isOld", "yes");
    localStorage.clear();
    localStorage.setItem("jamlong.autosave", model);
  }, model);
  await page.reload();
  await expect(tabs(page)).toHaveCount(1);
  await expect(front(page)).toHaveAccessibleName(
    "Single server, has unsaved changes",
  );
  await expect(plates(page)).toHaveCount(3);
  await page.reload();
  await expect(tabs(page)).toHaveCount(1);
  expect(
    await page.evaluate(() => localStorage.getItem("jamlong.autosave")),
  ).toBeNull();
});

test("two windows keep each other's models", async ({ page, context }) => {
  await starter(page);
  await page.waitForTimeout(500);
  const other = await context.newPage();
  await other.goto("/");
  await expect(tabs(other)).toHaveCount(1);
  await menu(other, "file", "Open the template: Call centre");
  await expect(tabs(other)).toHaveCount(2);
  await rename(other, "Calls", "Rings").catch(() => {});
  await other.close({ runBeforeUnload: false });

  await rename(page, "Packing", "Boxing");
  await page.reload();
  await expect(tabs(page)).toHaveCount(2);
  await tabs(page).first().click();
  await expect(plates(page).filter({ hasText: "Boxing" })).toBeVisible();
});

test("a run waits while another model is in front, and goes on from there", async ({
  page,
}) => {
  const clock = page.locator("input.clock, .clock input");
  const run = page.getByRole("button", { name: "Run", exact: true }).last();
  await starter(page);
  await page.getByRole("button", { name: "Fast-forward" }).click();
  const results = page.getByRole("region", { name: "Results" });
  await expect(page.getByTestId("status")).toHaveText(/Finished/);
  const first = await results.textContent();

  await starter(page);
  await expect(page.getByTestId("status")).not.toHaveText(/Finished/);
  await run.click();
  await expect(page.getByRole("button", { name: "Pause" })).toBeVisible();
  await page.waitForTimeout(400);

  // The first one still has its results, and the other one waits.
  await tabs(page).first().click();
  await expect(page.getByTestId("status")).toHaveText(/Finished/);
  expect(await results.textContent()).toBe(first);
  await page.waitForTimeout(300);
  await tabs(page).nth(1).click();
  await expect(page.getByTestId("status")).toHaveText(/Paused/);
  const held = await clock.inputValue();
  await page.waitForTimeout(300);
  expect(await clock.inputValue()).toBe(held);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(clock).not.toHaveValue(held);
});

test("an experiment waits too, and goes on where it stopped", async ({
  page,
}) => {
  const sheet = page.getByRole("dialog", { name: "Experiment" });
  const status = page.getByTestId("experiment-status");
  // So many orders that its runs take a while.
  const read = async (name: string) =>
    JSON.parse(
      await readFile(
        new URL(
          `../../../examples/single-server/${name}.json`,
          import.meta.url,
        ),
        "utf8",
      ),
    );
  const model = await read("model");
  model.blocks.orders.settings.every = "exponential(0.05 min)";
  await page.goto("about:blank");
  await page.goto(`/${toHash({ model, layout: await read("layout") })}`);
  await expect(plates(page)).toHaveCount(3);
  await page.keyboard.press("e");
  await sheet.getByLabel("Object").selectOption({ label: "Packing" });
  await sheet
    .getByLabel("Setting", { exact: true })
    .selectOption({ label: "Processing time" });
  await sheet.getByLabel("From (min)").fill("2");
  await sheet.getByLabel("To (min)").fill("4");
  await sheet.getByRole("button", { name: "Add these scenarios" }).click();
  await sheet.getByLabel("Replications").fill("1000");
  await sheet.getByRole("button", { name: "Run experiment" }).click();
  await expect(status).toHaveText(/^[1-9]\d* of 5000 runs$/);
  await page.keyboard.press("Escape");
  await starter(page);
  await expect(tabs(page)).toHaveCount(2);

  await page.keyboard.press("e");
  await expect(status).toHaveText("Not run yet");
  await page.keyboard.press("Escape");
  await tabs(page).first().click();
  await page.keyboard.press("e");
  await expect(status).toHaveText(/^[1-9]\d* of 5000 runs are done/);
  await sheet.getByLabel("Replications").fill("50");
  const others = sheet.getByRole("button", { name: "Run the others" });
  if (await others.isVisible()) await others.click();
  await expect(status).toHaveText("All 250 runs are done");
});

test("pictures come back to the model that they belong to", async ({
  page,
}) => {
  const details = page.getByRole("complementary", { name: "Details" });
  const url = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    [canvas.width, canvas.height] = [400, 200];
    canvas.getContext("2d")?.fillRect(0, 0, 400, 200);
    return canvas.toDataURL("image/png");
  });
  const buffer = Buffer.from(url.split(",")[1] ?? "", "base64");
  const picture = async () => {
    const choosing = page.waitForEvent("filechooser");
    await details.getByRole("button", { name: "Choose a picture" }).click();
    await (await choosing).setFiles({
      ...{ name: "hall.png", mimeType: "image/png", buffer },
    });
    await expect(details.getByLabel("Width", { exact: true })).toBeVisible();
  };
  const inBrowser = () =>
    page.evaluate(
      () =>
        new Promise<number[]>((resolve) => {
          const asked = indexedDB.open("jamlong", 1);
          asked.onsuccess = () => {
            const base = asked.result;
            const all = base
              .transaction("assets")
              .objectStore("assets")
              .getAll();
            all.onsuccess = () => {
              base.close();
              resolve(all.result.map((it) => Object.keys(it).length));
            };
          };
        }),
    );
  await starter(page);
  await picture();
  await starter(page);
  await picture();
  await starter(page);
  await expect.poll(inBrowser).toEqual([1, 1]);
  await page.reload();
  await expect(tabs(page)).toHaveCount(3);
  await tabs(page).nth(1).click();
  await expect(details.getByLabel("Width", { exact: true })).toBeVisible();
  const saving = page.waitForEvent("download");
  await page.keyboard.press("Control+s");
  const size = (await readFile(await (await saving).path())).length;
  expect(size).toBeGreaterThan(buffer.length / 2);
  await expect(front(page)).toHaveAccessibleName("Single server (2), saved");
  await page.getByRole("button", { name: "Close Single server (2)" }).click();
  await expect.poll(inBrowser).toEqual([1]);
});

test("a view comes back, also when a lesson makes the floor smaller", async ({
  page,
}) => {
  await starter(page);
  for (let i = 0; i < 3; i++) {
    await page.getByRole("button", { name: "Zoom in" }).click();
  }
  const box = () => plates(page).first().boundingBox();
  const before = await box();
  await menu(page, "help", "Lesson: Your first queue");
  await expect(page.getByRole("region", { name: "Lesson" })).toBeVisible();
  await tabs(page).first().click();
  await expect(page.getByRole("region", { name: "Lesson" })).toHaveCount(0);
  await page.waitForTimeout(200);
  expect(await box()).toEqual(before);
});
