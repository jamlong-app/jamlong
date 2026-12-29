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

const read = (name: string, file: string) =>
  JSON.parse(
    readFileSync(
      new URL(`../../../examples/${name}/${file}.json`, import.meta.url),
      "utf8",
    ),
  );
const open = async (page: Page, name: string) => {
  const [model, layout] = [read(name, "model"), read(name, "layout")];
  await page.goto(`/${toHash({ model, layout })}`);
  await expect(page.locator(".plate").first()).toBeVisible();
};
const details = (page: Page) =>
  page.getByRole("complementary", { name: "Details" });
const message = (page: Page) => page.locator(".message");
const drag = async (page: Page, from: number[], to: number[]) => {
  const box = await page.getByTestId("floor").boundingBox();
  const at = ([x = 0, y = 0]: number[]) =>
    [(box?.x ?? 0) + x, (box?.y ?? 0) + y] as const;
  await page.mouse.move(...at(from));
  await page.mouse.down();
  await page.mouse.move(...at(to), { steps: 4 });
  await page.mouse.up();
};

test("a link follows the paths that were drawn", async ({ page }) => {
  await open(page, "single-server");
  const link = page.getByRole("button", {
    name: "Link Orders arrive → Packing",
  });
  await link.click();
  await details(page)
    .getByLabel("Line", { exact: true })
    .selectOption("Along the paths");
  await expect(message(page)).toContainText("there are none on this floor");

  const short = Number.parseFloat((await link.textContent()) ?? "");
  await page.getByRole("button", { name: "Path", exact: true }).click();
  const floor = page.getByTestId("floor");
  const box = await floor.boundingBox();
  const low = (box?.height ?? 0) - 40;
  await expect(message(page)).toContainText("where the path begins");
  await floor.click({ position: { x: 60, y: low } });
  await expect(message(page)).toContainText("Click the next point");
  await floor.click({ position: { x: (box?.width ?? 0) - 320, y: low } });
  await message(page).getByRole("button", { name: "Done" }).click();
  await expect(message(page)).toBeHidden();
  await expect
    .poll(async () => Number.parseFloat((await link.textContent()) ?? ""))
    .toBeGreaterThan(short + 2);
  await page.getByRole("button", { name: "Fast-forward" }).click();
  await expect(page.getByTestId("status")).toHaveText(/^Finished/);

  // One way, against it: there is no way any more.
  await floor.click({ position: { x: 90, y: low } });
  await details(page).getByLabel("Direction").selectOption("One way");
  await details(page).getByRole("button", { name: "Turn around" }).click();
  await expect(message(page)).toContainText("do not lead from one end");
  await page.keyboard.press("Delete");
  await expect(message(page)).toContainText("there are none on this floor");
});

test("areas and measurements, with the mouse and with the keyboard", async ({
  page,
}) => {
  await open(page, "single-server");
  await page.getByRole("button", { name: "Area", exact: true }).click();
  await drag(page, [60, 60], [260, 160]);
  const area = page.getByRole("button", { name: "Area Area 1" });
  await expect(area).toHaveAttribute("aria-pressed", "true");
  const name = details(page).getByLabel("Name");
  await name.fill("Goods in");
  await name.press("Enter");
  await expect(
    page.getByRole("button", { name: "Area Goods in" }),
  ).toBeVisible();

  await name.blur();
  await page.keyboard.press("m");
  await expect(message(page)).toContainText("Drag from one place");
  await page.keyboard.press("Enter");
  const line = page.getByRole("button", { name: "Measurement 10 m" });
  await expect(line).toHaveAttribute("aria-pressed", "true");
  const end = details(page).getByLabel("To", { exact: true });
  const from = await details(page).getByLabel("From").inputValue();
  const [x = 0, y = 0] = from.slice(1, -1).split(", ").map(Number);
  await end.fill(`${x + 12.5} ${y}`);
  await end.press("Enter");
  await expect(
    page.getByRole("button", { name: "Measurement 12.5 m" }),
  ).toBeVisible();
  await end.blur();
  await page.keyboard.press("Control+z");
  await expect(line).toBeVisible();
});

test("a plan of the building is put to scale and stays after a reload", async ({
  page,
}) => {
  await open(page, "single-server");
  // A picture that the browser draws: 400 x 200 with a frame.
  const url = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    [canvas.width, canvas.height] = [400, 200];
    const pen = canvas.getContext("2d") as CanvasRenderingContext2D;
    pen.fillStyle = "white";
    pen.fillRect(0, 0, 400, 200);
    pen.lineWidth = 6;
    pen.strokeRect(10, 10, 380, 180);
    pen.strokeRect(10, 10, 120, 90);
    return canvas.toDataURL("image/png");
  });
  const buffer = Buffer.from(url.split(",")[1] ?? "", "base64");
  const [chooser] = await Promise.all([
    page.waitForEvent("filechooser"),
    details(page).getByRole("button", { name: "Choose a picture" }).click(),
  ]);
  await chooser.setFiles({ name: "hall.png", mimeType: "image/png", buffer });
  const width = details(page).getByLabel("Width", { exact: true });
  await expect(width).toHaveValue("40");

  await details(page).getByRole("button", { name: "Set the scale" }).click();
  await expect(message(page)).toContainText("whose length you know");
  await drag(page, [100, 300], [300, 300]);
  const known = page.getByLabel("It is this long in the building");
  await known.fill("20 m");
  await known.press("Enter");
  await expect(known).toBeHidden();
  await expect(width).not.toHaveValue("40");
  const now = await width.inputValue();
  await page.screenshot({ path: test.info().outputPath("plan.png") });

  await page.reload();
  await expect(width).toHaveValue(now);
  await details(page)
    .getByRole("button", { name: "Remove the picture" })
    .click();
  await expect(
    details(page).getByRole("button", { name: "Choose a picture" }),
  ).toBeVisible();
});

test("the example with aisles, in Plan and in 3D", async ({ page }) => {
  await open(page, "aisles");
  await expect(page.getByRole("button", { name: "Area Rack A" })).toBeVisible();
  await page.locator("[data-tour=run]").click();
  await page.waitForTimeout(1500);
  await page.screenshot({ path: test.info().outputPath("aisles.png") });
  await page.getByRole("button", { name: "3D", exact: true }).click();
  await page.waitForTimeout(300);
  await page.screenshot({ path: test.info().outputPath("aisles-3d.png") });
});
