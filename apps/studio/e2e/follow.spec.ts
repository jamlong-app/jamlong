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
const open = (page: Page, name: string) =>
  page.goto(
    `/${toHash({ model: read(name, "model"), layout: read(name, "layout") })}`,
  );
const plate = (page: Page, name: string) =>
  page.locator(".plate").filter({ hasText: name });
const details = (page: Page) =>
  page.getByRole("complementary", { name: "Details" });
const status = (page: Page) => page.getByTestId("status");
const notice = (page: Page) => page.locator(".message");
const output = (page: Page) => page.getByRole("log", { name: "Output" });
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) {
    await page.screenshot({ path: `${process.env.SHOTS}/follow-${name}.png` });
  }
};

test("a run stops at an event, and one order can be followed", async ({
  page,
}) => {
  await open(page, "single-server");
  await plate(page, "Packing").click();
  await details(page).getByLabel("processing starts").check();
  await page.getByRole("button", { name: "Fast-forward" }).click();
  await expect(notice(page)).toContainText(
    /The run stopped at 08:.*Packing, Entity 1, processing starts/,
  );
  await expect(status(page)).toHaveText(/^Paused/);
  await shot(page, "stopped");

  // The order that the worker has now is on the floor. Its place is found by
  // looking for it, as a person would.
  const plateBox = await plate(page, "Packing").boundingBox();
  const floor = await page.getByTestId("floor").boundingBox();
  if (!plateBox || !floor) throw new Error("There is no floor");
  const heading = details(page).getByRole("heading", { name: /^Entity 1/ });
  const [x, y] = [plateBox.x + plateBox.width / 2, plateBox.y];
  search: for (let up = 10; up < 110; up += 12) {
    for (let across = -90; across <= 90; across += 12) {
      await page.mouse.click(x + across, y - up);
      if (await heading.isVisible()) break search;
    }
  }
  await expect(heading).toBeVisible();
  await expect(details(page)).toContainText("In process at Packing");
  const journey = details(page).getByRole("list", {
    name: "What happened to it",
  });
  await expect(journey).toContainText("Packing");
  await shot(page, "followed");

  // From event to event of this order, until it has left.
  await details(page).getByLabel("Stop the run at its next event").check();
  await page.getByRole("button", { name: "Fast-forward" }).click();
  await expect(notice(page)).toContainText(/Packing, Entity 1/);
  await expect(details(page)).toContainText("On its way: Packing");
  await details(page)
    .getByRole("button", { name: "Show in the output" })
    .click();
  await expect(output(page)).toContainText("Entity 1");
  await expect(output(page)).not.toContainText("Entity 2 ");
  await shot(page, "output");
  await details(page).getByRole("button", { name: "Stop following" }).click();

  // Without stops the run goes to its end.
  await expect(details(page)).toContainText("Packing: processing starts");
  await details(page)
    .getByRole("button", { name: "Do not stop at: Packing: processing starts" })
    .click();
  await page.getByRole("button", { name: "Fast-forward" }).click();
  await expect(status(page)).toHaveText(/^Finished/);
});

test("a run stops at a step of the logic", async ({ page }) => {
  // On a lower floor, the name of the order check waits for a closer look.
  await page.setViewportSize({ width: 1280, height: 752 });
  await open(page, "rush-orders");
  await plate(page, "Check the order").click();
  await page.keyboard.press("l");
  const editor = page.getByRole("dialog");
  await editor
    .getByRole("button", { name: /^High priority/ })
    .first()
    .click();
  await editor.getByLabel("Stop the run at this step").check();
  await shot(page, "step");
  await editor.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Fast-forward" }).click();
  await expect(notice(page)).toContainText(/Check the order, Entity 1, step 1/);
});
