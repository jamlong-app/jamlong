import { expect, type Locator, type Page, test } from "@playwright/test";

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

const status = (page: Page) => page.getByTestId("status");
const plate = (page: Page, name: string) =>
  page.locator(".plate").filter({ hasText: name });
const menu = async (page: Page, name: string, item: string) => {
  await page.locator(`[data-menu=${name}]`).click();
  await page.getByRole("menuitem", { name: item }).click();
};
/** The document as it was saved, a moment after the last change. */
const saved = (page: Page) =>
  page.evaluate(() => {
    const { front } = JSON.parse(
      localStorage.getItem("jamlong.models") ?? "{}",
    );
    return JSON.parse(localStorage.getItem(`jamlong.model.${front}`) ?? "{}");
  });
const drag = async (
  page: Page,
  from: { x: number; y: number },
  dx: number,
  dy: number,
) => {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + dx / 2, from.y + dy / 2);
  await page.mouse.move(from.x + dx, from.y + dy, { steps: 4 });
  await page.mouse.up();
};
const middle = async (selector: Locator) => {
  const box = await selector.boundingBox();
  if (!box) throw new Error("It is not on the screen");
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

test("builds M/M/1 from an empty floor, runs it, and undoes and redoes it all", async ({
  page,
}) => {
  const details = page.getByRole("complementary", { name: "Details" });
  const undo = page.getByRole("button", { name: "Undo" });
  const redo = page.getByRole("button", { name: "Redo" });
  await expect(status(page)).toHaveText("No objects yet");

  // A Source, then each next object with its + button.
  await page.getByRole("button", { name: "Add a Source" }).click();
  await expect(status(page)).toHaveText(/error/);
  for (const [after, next] of [
    ["Source", "Service"],
    ["Service", "Sink"],
  ]) {
    await page
      .getByRole("button", { name: `Add the next object after ${after}` })
      .click();
    await page.getByRole("menuitem", { name: next }).click();
  }
  await expect(status(page)).toHaveText("Ready");

  // 80% busy: an order each 5 min on average, and 4 min of work.
  await plate(page, "Source").click();
  await details.getByLabel("Interarrival time").fill("5");
  await expect(details.getByRole("alert")).toContainText(
    "needs a time, such as 5 min",
  );
  await details.getByLabel("Interarrival time").fill("exponential(300 s)");
  await plate(page, "Service").click();
  await details.getByLabel("Name").fill("Packing");
  await details.getByLabel("Processing time").fill("exponential(240 s)");
  await expect(plate(page, "Packing")).toBeVisible();

  // 24 h, computed at once.
  await page.getByLabel("Stop at").fill("08:00");
  await page.getByLabel("Stop at").press("Enter");
  await page.getByRole("button", { name: "Fast-forward" }).click();
  await expect(status(page)).toHaveText(/^Finished/);
  const results = page.getByRole("region", { name: /^Results/ });
  const row = results.locator("dl div").filter({ hasText: "Utilisation" });
  const busy = Number.parseFloat((await row.locator("dd").textContent()) ?? "");
  expect(busy).toBeGreaterThan(55);
  expect(busy).toBeLessThan(100);

  // Every step back to the empty floor, and forward again.
  await page.waitForTimeout(500);
  const built = await saved(page);
  let steps = 0;
  while (await undo.isEnabled()) {
    await undo.click();
    steps++;
  }
  expect(steps).toBeGreaterThanOrEqual(7);
  await expect(page.getByText("Where do entities come from?")).toBeVisible();
  while (await redo.isEnabled()) await redo.click();
  await expect(status(page)).toHaveText("Ready");
  await page.waitForTimeout(500);
  expect(await saved(page)).toEqual(built);
});

test("the first steps on an empty floor fit into their card", async ({
  page,
}) => {
  const card = page.locator(".empty");
  await expect(card.getByRole("button")).not.toHaveCount(0);
  const spill = await card.evaluate((it) => it.scrollWidth - it.clientWidth);
  expect(spill).toBe(0);
});

test("run controls, step, jump and an edit during the run", async ({
  page,
}) => {
  await page.getByRole("button", { name: "Open starter model" }).click();
  await expect(status(page)).toHaveText("Ready");
  const clock = page.getByLabel("Simulation time. Type a time");
  await page.getByRole("button", { name: "Step" }).click();
  await expect(clock).not.toHaveValue("05/01/2026 08:00:00.000");
  await expect(status(page)).toHaveText("Paused");

  // On a button, Space presses it. Clicking the floor leaves the button.
  await page.getByTestId("floor").click({ position: { x: 300, y: 60 } });
  await page.locator("body").press("Space");
  await expect(status(page)).toHaveText("Running");
  await page.locator("body").press("Space");
  await expect(status(page)).toHaveText("Paused");
  await expect(page.getByRole("button", { name: "Continue" })).toBeVisible();

  await clock.fill("9:15:30.250");
  await clock.press("Enter");
  await expect(clock).toHaveValue("05/01/2026 09:15:30.250");
  await clock.fill("7:00");
  await clock.press("Enter");
  await expect(
    page.getByText("Enter a time from 05/01/2026 08:00 to 05/01/2026 16:00"),
  ).toBeVisible();
  await clock.press("Escape");

  // The same period is replayed with one more worker.
  await plate(page, "Packing").click();
  await page.getByLabel("Capacity", { exact: true }).fill("2");
  await expect(plate(page, "Packing")).toContainText("/2");
  await expect(clock).toHaveValue("05/01/2026 09:15:30.250");
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  await expect(status(page)).toHaveText("Stopped");
  await expect(
    page.getByText("Up to 09:15, where it was stopped."),
  ).toBeVisible();
});

test("objects, nodes, corners and links are changed on the floor", async ({
  page,
}) => {
  await page.getByRole("button", { name: "Open starter model" }).click();
  await plate(page, "Packing").click();
  const undo = page.getByRole("button", { name: "Undo" });
  const layout = async () => {
    await page.waitForTimeout(450);
    return (await saved(page)).layout;
  };
  const before = await layout();

  await drag(page, await middle(plate(page, "Packing")), 0, 60);
  const moved = await layout();
  expect(moved.blocks.packing.y).toBeGreaterThan(before.blocks.packing.y);
  await undo.click();
  await expect(undo).toBeDisabled();

  await drag(
    page,
    await middle(page.getByTitle("Drag to resize").last()),
    50,
    30,
  );
  expect((await layout()).blocks.packing.width).toBeGreaterThan(10);
  await undo.click();
  const node = page.getByTitle(/move the IN node/);
  await drag(page, await middle(node), 30, 0);
  expect((await layout()).blocks.packing.inNode.x).toBeGreaterThan(0);
  await node.dblclick();
  expect((await layout()).blocks.packing.inNode).toBeUndefined();

  // A turning point, through the tag of the first link.
  await page
    .getByRole("button", { name: "Link Orders arrive → Packing" })
    .click();
  await drag(
    page,
    await middle(page.getByTitle("Drag to bend the link here")),
    0,
    60,
  );
  expect((await layout()).connections.l1.turns).toHaveLength(1);
  await page.getByLabel("Line", { exact: true }).selectOption("curve");
  expect((await layout()).connections.l1.line).toBe("curve");
  await page.getByTitle(/Double-click removes it/).dblclick();
  expect((await layout()).connections.l1.turns).toHaveLength(0);
});

test("keys, right-click menu, quick add and search", async ({ page }) => {
  await page.getByRole("button", { name: "Open starter model" }).click();
  await plate(page, "Packing").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Turn off" }).click();
  await expect(plate(page, "Packing")).toContainText("Off");
  await page.locator("body").press("F2");
  await page.getByLabel("New name").fill("Bench");
  await page.getByLabel("New name").press("Enter");
  await expect(plate(page, "Bench")).toBeVisible();
  await page.locator("body").press("Control+d");
  await expect(plate(page, "Bench 2")).toBeVisible();
  await page.locator("body").press("Delete");
  await expect(plate(page, "Bench 2")).toHaveCount(0);

  // An object that was copied in another window.
  await page.evaluate(() => {
    const clipboardData = new DataTransfer();
    const block = { name: "Far", settings: { kind: "queue" } };
    const text = JSON.stringify({ jamlong: 1, block, layout: { x: 0, y: 9 } });
    clipboardData.setData("text", text);
    document.body.dispatchEvent(
      new ClipboardEvent("paste", { clipboardData, bubbles: true }),
    );
  });
  await expect(plate(page, "Far")).toBeVisible();

  const floor = await page.getByTestId("floor").boundingBox();
  if (!floor) throw new Error("There is no floor");
  await page.mouse.dblclick(
    floor.x + floor.width / 2,
    floor.y + floor.height - 60,
  );
  await expect(
    page.getByRole("dialog", { name: "Add an object" }).locator(".tile"),
  ).toHaveCount(3);
  await page
    .getByLabel("Find an object to add")
    .or(page.getByRole("dialog").getByRole("searchbox"))
    .fill("staff");
  await page.keyboard.press("Enter");
  await expect(plate(page, "Resource pool")).toBeVisible();

  await page.locator("#find-object").fill("wait");
  // Objects come first, and then the parts of packs that say it.
  const found = page.locator(".objects .tile");
  await expect(found.nth(3)).toBeVisible();
  expect((await found.allTextContents()).slice(0, 3)).toEqual([
    "Queue",
    "Hold",
    "Match",
  ]);
  await menu(page, "view", "Outline");
  await page
    .getByRole("complementary", { name: "Outline" })
    .getByRole("button", { name: /Bench/ })
    .first()
    .focus();
  await page.keyboard.press("Delete");
  await expect(plate(page, "Bench")).toHaveCount(0);
});

test("keeps the work after a reload, and shows both views and themes", async ({
  page,
}) => {
  await page.getByRole("button", { name: "Open starter model" }).click();
  await menu(page, "view", "Dark theme");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.getByRole("button", { name: "3D" }).click();
  await page.waitForTimeout(500);
  await page.reload();
  await expect(plate(page, "Packing")).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await menu(page, "help", "About Jamlong");
  await expect(page.getByRole("dialog")).toContainText("จำลอง");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});
