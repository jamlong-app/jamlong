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

/** A wavy sheet of `side` x `side` squares, as another program would save it. */
function sheet(side: number): Buffer {
  const count = (side + 1) ** 2;
  const places = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const [x, z] = [i % (side + 1), Math.floor(i / (side + 1))];
    places.set([x / side, 0.2 * Math.sin((x + z) / 9), z / side], i * 3);
  }
  const corners = new Uint32Array(side * side * 6);
  for (let i = 0; i < side * side; i++) {
    const a = i + Math.floor(i / side);
    const b = a + side + 1;
    corners.set([a, b, a + 1, a + 1, b, b + 1], i * 6);
  }
  const text = JSON.stringify({
    asset: { version: "2.0", generator: "test" },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    materials: [
      { pbrMetallicRoughness: { baseColorFactor: [0.8, 0.1, 0, 1] } },
    ],
    meshes: [
      {
        primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0 }],
      },
    ],
    accessors: [
      {
        ...{ bufferView: 0, componentType: 5126, count, type: "VEC3" },
        ...{ min: [0, -0.2, 0], max: [1, 0.2, 1] },
      },
      {
        ...{ bufferView: 1, componentType: 5125, type: "SCALAR" },
        count: corners.length,
      },
    ],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: places.byteLength },
      {
        ...{ buffer: 0, byteOffset: places.byteLength },
        byteLength: corners.byteLength,
      },
    ],
    buffers: [{ byteLength: places.byteLength + corners.byteLength }],
  });
  const json = Buffer.from(text.padEnd(Math.ceil(text.length / 4) * 4));
  const data = Buffer.concat([
    Buffer.from(places.buffer),
    Buffer.from(corners.buffer),
  ]);
  const word = (...all: number[]) => Buffer.from(Uint32Array.from(all).buffer);
  return Buffer.concat([
    word(0x46546c67, 2, 28 + json.length + data.length),
    ...[word(json.length, 0x4e4f534a), json],
    ...[word(data.length, 0x004e4942), data],
  ]);
}

test("an object gets a supplied model, and later its tile again", async ({
  page,
}) => {
  await open(page, "single-server");
  await page.locator(".plate").filter({ hasText: "Packing" }).click();
  const looks = details(page).getByLabel("Looks like");
  await looks.selectOption("Packing table");
  await details(page).getByRole("button", { name: "Turn it" }).click();
  await expect(looks).toHaveValue("table");
  await page.screenshot({ path: test.info().outputPath("table.png") });
  await looks.selectOption("Standard tile");
  await expect(
    details(page).getByRole("button", { name: "Turn it" }),
  ).toHaveCount(0);
});

test("a large model is made simpler, and is still there after a reload", async ({
  page,
}) => {
  await open(page, "single-server");
  await page.locator(".plate").filter({ hasText: "Packing" }).click();
  const chooser = page.waitForEvent("filechooser");
  await details(page)
    .getByRole("button", { name: "Use a picture or 3D model" })
    .click();
  await (await chooser).setFiles({
    ...{ name: "sheet.glb", mimeType: "model/gltf-binary" },
    buffer: sheet(100),
  });
  await expect(page.locator(".message")).toContainText("had 20,000 triangles");
  await expect(details(page).getByLabel("Looks like")).toHaveValue("file");
  await expect(details(page)).toContainText("of 20,000");
  await details(page)
    .getByLabel("Detail", { exact: true })
    .selectOption("Up to 1,500");
  await expect(page.locator(".message")).toContainText("to 1,");
  await page.screenshot({ path: test.info().outputPath("sheet.png") });

  await page.waitForTimeout(600);
  await page.goto("/");
  await page.reload();
  await page.locator(".plate").filter({ hasText: "Packing" }).click();
  await expect(details(page)).toContainText("Triangles");
});

test("a file that is no model says so", async ({ page }) => {
  await open(page, "single-server");
  await page.locator(".plate").filter({ hasText: "Packing" }).click();
  const chooser = page.waitForEvent("filechooser");
  await details(page)
    .getByRole("button", { name: "Use a picture or 3D model" })
    .click();
  await (await chooser).setFiles({
    ...{ name: "bad.glb", mimeType: "model/gltf-binary" },
    buffer: Buffer.from("nothing"),
  });
  await expect(page.locator(".message")).toContainText("could not be read");
});

test("the heatmap shows where orders wait, work and go", async ({ page }) => {
  await open(page, "aisles");
  await page.getByRole("button", { name: "Heatmap", exact: true }).click();
  const heat = page.getByRole("region", { name: "Heatmap" });
  await expect(heat).toContainText("Run the model");
  await page.getByRole("button", { name: "Fast-forward" }).click();
  await expect(page.getByTestId("status")).toHaveText(/^Finished/);
  await heat.getByRole("button", { name: "Utilisation" }).click();
  await expect(heat).toContainText("100%");
  await page.screenshot({ path: test.info().outputPath("busy.png") });
  await heat.getByRole("button", { name: "Traffic" }).click();
  await expect(heat).toContainText("square metre");
  await page.screenshot({ path: test.info().outputPath("trips.png") });
  await heat.getByRole("button", { name: "Turn the heatmap off" }).click();
  await expect(heat).toHaveCount(0);
});
