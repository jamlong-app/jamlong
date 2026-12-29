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
const open = (page: Page, name: string) => {
  const [model, layout] = [read(name, "model"), read(name, "layout")];
  return page.goto(`/${toHash({ model, layout })}`);
};
const status = (page: Page) => page.getByTestId("status");
const plate = (page: Page, name: string) =>
  page.locator(".plate").filter({ hasText: name });
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) {
    await page.screenshot({ path: `${process.env.SHOTS}/sub-${name}.png` });
  }
};

test("objects become a block of their own, used twice", async ({ page }) => {
  await open(page, "table");
  await expect(status(page)).toHaveText("Ready");
  const details = page.getByRole("complementary", { name: "Details" });
  await plate(page, "Packing").click();
  await plate(page, "Weighing").click({ modifiers: ["Shift"] });
  await shot(page, "chosen");
  await page.keyboard.press("Control+g");
  const table = plate(page, "Subsystem");
  await expect(table).toHaveCount(1);
  await expect(plate(page, "Packing")).toHaveCount(0);

  // Its inside is a floor, with the same menus and panels.
  await table.dblclick();
  const path = page.getByRole("navigation", { name: "Open floor" });
  await expect(path).toContainText("One table");
  await expect(path).toContainText("Only this copy");
  await expect(plate(page, "Way in")).toBeVisible();
  await plate(page, "Packing").click();
  await details
    .getByRole("button", { name: "Let each copy set Packing, capacity" })
    .click();
  await shot(page, "inside");
  await path.getByRole("button", { name: "One table" }).click();
  await expect(path).toHaveCount(0);

  await table.click();
  await page.keyboard.press("Control+d");
  await details.getByLabel("Packing, capacity").fill("2");
  await plate(page, "Subsystem 2").press("k");
  await plate(page, "Shipped").click();
  await plate(page, "Orders arrive").click();
  await page.keyboard.press("k");
  await plate(page, "Subsystem 2").click();
  await expect(status(page)).toHaveText("Ready");

  // Both work, and each shows the sum of its inside.
  await page.getByLabel(/Type a time to jump/).fill("12:00");
  await page.keyboard.press("Enter");
  await expect(status(page)).toHaveText("Paused");
  await expect(plate(page, "Subsystem 2")).toContainText(/Work|Inside/);
  await shot(page, "two");
  await page.getByRole("button", { name: "Fast-forward" }).click();
  await expect(status(page)).toHaveText(/^Finished/);

  // The output names the way to an object, and goes there.
  await page.getByRole("button", { name: "Output", exact: true }).click();
  await page.getByLabel("Search the output").fill("subsystem 2 › packing");
  const line = page.locator(".line").first();
  await expect(line).toContainText("Subsystem 2 › Packing");
  await line.click();
  await expect(path).toContainText("Subsystem 2");
  await expect(path).toContainText("changes all 2 copies");
  await expect(plate(page, "Packing")).toHaveAttribute("aria-pressed", "true");

  // Back on the main floor, one of them can be taken apart again.
  await page.keyboard.press("u");
  await plate(page, "Subsystem 2").click();
  await page.keyboard.press("Control+Shift+G");
  await expect(plate(page, "Packing")).toBeVisible();
  await expect(status(page)).toHaveText("Ready");
});

test("a rectangle selects, and the chosen objects move together", async ({
  page,
}) => {
  await open(page, "table");
  await expect(status(page)).toHaveText("Ready");
  const floor = await page.getByTestId("floor").boundingBox();
  if (!floor) throw new Error("There is no floor");
  await page.keyboard.down("Shift");
  await page.mouse.move(floor.x + 20, floor.y + 90);
  await page.mouse.down();
  await page.mouse.move(
    floor.x + floor.width - 30,
    floor.y + floor.height - 60,
    {
      steps: 4,
    },
  );
  await page.mouse.up();
  await page.keyboard.up("Shift");
  await expect(page.locator('.plate[aria-pressed="true"]')).toHaveCount(4);
  const before = await plate(page, "Shipped").boundingBox();
  await page.keyboard.press("ArrowDown");
  await expect
    .poll(async () => (await plate(page, "Shipped").boundingBox())?.y)
    .toBeGreaterThan(before?.y ?? 0);
  await page.keyboard.press("Delete");
  await expect(page.locator(".plate")).toHaveCount(0);
  await page.keyboard.press("Control+z");
  await expect(page.locator(".plate")).toHaveCount(4);

  // The outline selects several as well.
  await page.locator("[data-menu=view]").click();
  await page.getByRole("menuitem", { name: "Outline" }).click();
  const outline = page.getByRole("complementary", { name: "Outline" });
  await outline
    .getByRole("button", { name: /^Packing/ })
    .first()
    .click();
  await outline
    .getByRole("button", { name: /^Weighing/ })
    .first()
    .click({ modifiers: ["Shift"] });
  await expect(page.locator('.plate[aria-pressed="true"]')).toHaveCount(2);
});
