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
const compass = (page: Page) => page.getByRole("button", { name: /^Turned/ });
const plan = (page: Page) =>
  page.getByRole("main").getByRole("button", { name: "Plan", exact: true });
const menu = (page: Page) => page.getByRole("menu");
const drag = async (
  page: Page,
  button: "right" | "middle" | "left",
  by: [number, number],
  from?: { x: number; y: number },
) => {
  const box = await page.getByTestId("floor").boundingBox();
  const start = from ?? { x: (box?.x ?? 0) + 60, y: (box?.y ?? 0) + 60 };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down({ button });
  await page.mouse.move(start.x + by[0] / 2, start.y + by[1] / 2);
  await page.mouse.move(start.x + by[0], start.y + by[1]);
  await page.mouse.up({ button });
};

test("the right and the middle button turn and tilt the floor", async ({
  page,
}) => {
  await open(page, "single-server");
  await expect(compass(page)).toHaveAccessibleName(
    "Turned 0°, seen from 90° above the floor.",
  );
  await drag(page, "right", [-100, -100]);
  await expect(compass(page)).toHaveAccessibleName(
    "Turned 40°, seen from 60° above the floor.",
  );
  await expect(menu(page)).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "3D", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  // All the way round, and not lower than the floor allows.
  await drag(page, "middle", [-400, -300]);
  await expect(compass(page)).toHaveAccessibleName(
    "Turned -160°, seen from 15° above the floor.",
  );
  // Without a drag, the right button still opens the menu, on objects too.
  await page.waitForTimeout(350);
  await page.locator(".plate").first().click({ button: "right" });
  await expect(menu(page)).toBeVisible();
  await expect(menu(page)).toContainText("Properties");
  await page.keyboard.press("Escape");
  // Straight above and not turned is the plan again.
  await plan(page).click();
  await drag(page, "right", [-40, -40]);
  await drag(page, "right", [40, 60]);
  await expect(plan(page)).toHaveAttribute("aria-pressed", "true");
});

test("the compass turns the floor and resets it", async ({ page }) => {
  await open(page, "single-server");
  const box = await compass(page).boundingBox();
  const middle = {
    x: (box?.x ?? 0) + 34,
    y: (box?.y ?? 0) + 34,
  };
  await drag(page, "left", [100, -100], middle);
  await expect(compass(page)).toHaveAccessibleName(
    "Turned -40°, seen from 60° above the floor.",
  );
  await compass(page).focus();
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowDown");
  await expect(compass(page)).toHaveAccessibleName(
    "Turned -25°, seen from 50° above the floor.",
  );
  await compass(page).click();
  await expect(compass(page)).toHaveAccessibleName(
    "Turned 14°, seen from 49° above the floor.",
  );
});

test("a location is one field and one step back", async ({ page }) => {
  await open(page, "single-server");
  await page.locator(".plate").filter({ hasText: "Packing" }).click();
  const location = details(page).getByLabel("Location");
  const before = await location.inputValue();
  expect(before).toMatch(/^\(-?[\d.]+, -?[\d.]+\)$/);
  await location.pressSequentially("x");
  await expect(details(page).getByRole("alert")).toHaveText(
    "Enter x and y, such as (4, 24).",
  );
  await location.fill("");
  await location.pressSequentially("12, 7.5");
  await location.blur();
  await expect(location).toHaveValue("(12, 7.5)");
  const node = details(page).getByLabel("IN node");
  await node.fill("1 2");
  await node.blur();
  await expect(node).toHaveValue("(1, 2)");
  await node.fill("");
  await node.blur();
  await expect(node).toHaveValue("");
  for (let i = 0; i < 3; i++) await page.keyboard.press("Control+z");
  await expect(location).toHaveValue(before);
});

test.describe("with motion", () => {
  test.use({ contextOptions: { reducedMotion: "no-preference" } });

  test("the view glides to where a button sends it", async ({ page }) => {
    await open(page, "single-server");
    const end = "Turned 14°, seen from 49° above the floor.";
    const tilts = await page.evaluate(async (end) => {
      const labels = new Set<string>();
      const it = document.querySelector(".compass");
      const button = [...document.querySelectorAll("button")].find(
        ({ textContent }) => textContent === "3D",
      );
      button?.click();
      const start = performance.now();
      // The first picture in 3D can take a while.
      while (!labels.has(end) && performance.now() - start < 5000) {
        labels.add(it?.getAttribute("aria-label") ?? "");
        await new Promise(requestAnimationFrame);
      }
      return [...labels];
    }, end);
    expect(tilts.length).toBeGreaterThan(3);
    expect(tilts.at(-1)).toBe(end);
  });

  test("pop-ups fade away, and nothing stays behind", async ({ page }) => {
    await open(page, "single-server");
    const bar = page.getByRole("menubar");
    const item = (name: string) => bar.getByRole("menuitem", { name });
    const leaving = page.locator("[data-leaving]");
    // What was seen is written down, since it is gone after 90 ms.
    await page.evaluate(() => {
      const seen: string[] = [];
      Object.assign(window, { seen });
      new MutationObserver((changes) => {
        for (const { target } of changes)
          seen.push((target as Element).className);
      }).observe(document.body, {
        ...{ subtree: true, attributeFilter: ["data-leaving"] },
      });
    });
    const seen = () =>
      page.evaluate(() => (window as never as { seen: string[] }).seen.length);
    await bar.getByRole("button", { name: "File" }).click();
    await expect(item("New model")).toBeVisible();
    // From menu to menu, nothing fades.
    await bar.getByRole("button", { name: "View" }).hover();
    await expect(item("Reset the view")).toBeVisible();
    expect(await seen()).toBe(0);
    await item("Reset the view").click();
    await expect(menu(page)).toHaveCount(0);
    expect(await seen()).toBe(1);
    await expect(leaving).toHaveCount(0);
    // A window that Escape closes.
    await bar.getByRole("button", { name: "Help" }).click();
    await item("About Jamlong").click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(await seen()).toBe(3);
    await expect(leaving).toHaveCount(0);
    await page.locator(".plate").first().click();
    await expect(details(page).getByLabel("Location")).toBeVisible();
  });

  test("the highlight of the tabs slides", async ({ page }) => {
    await open(page, "single-server");
    const mark = page.locator(".page-tabs .mark");
    const left = () => mark.evaluate((it) => it.getBoundingClientRect().left);
    const before = await left();
    await page
      .getByRole("button", { name: "Definitions", exact: true })
      .click();
    const tab = await page
      .getByRole("button", { name: "Definitions", exact: true })
      .boundingBox();
    expect(await left()).toBeLessThan(tab?.x ?? 0);
    await expect.poll(left).toBeCloseTo(tab?.x ?? 0, 0);
    expect(tab?.x ?? 0).toBeGreaterThan(before);
  });
});
