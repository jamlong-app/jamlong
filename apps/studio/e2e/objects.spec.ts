import { readdirSync, readFileSync } from "node:fs";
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

test("every example runs in the studio, to the end", async ({ page }) => {
  for (const name of readdirSync(examples)) {
    await page.goto("about:blank");
    await open(page, name);
    await expect(status(page), name).toHaveText("Ready");
    await page.getByRole("button", { name: "Fast-forward" }).click();
    await expect(status(page), name).toHaveText(/^Finished/);
    if (process.env.SHOTS) {
      await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
    }
  }
});

test("exits have numbers, and Details changes them", async ({ page }) => {
  await open(page, "rework");
  const tag = page.getByRole("button", { name: "Link Check → Not right" });
  await expect(tag).toContainText("Exit 1");
  await tag.click();
  const details = page.getByRole("complementary", { name: "Details" });
  await details.getByLabel("Order", { exact: true }).selectOption("Exit 2");
  await expect(tag).toContainText("Exit 2");
  await expect(
    page.getByRole("button", { name: "Link Check → Shipped" }),
  ).toContainText("Exit 1");

  // The share only counts for one of the rules.
  await page.locator(".plate").filter({ hasText: "Check" }).click();
  await expect(details.getByLabel("Exit 1 share")).toHaveValue("15%");
  await details.getByLabel("Choose by").selectOption("Take turns");
  await expect(details.getByLabel("Exit 1 share")).toHaveCount(0);
});
