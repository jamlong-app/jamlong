// Links that are conveyors, from the form to the results.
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
const finish = async (page: Page) => {
  await page.getByRole("button", { name: "Fast-forward" }).click();
  await expect(page.getByTestId("status")).toHaveText(/^Finished/);
};

test("a link becomes a conveyor, and back", async ({ page }) => {
  await open(page, "single-server");
  await page
    .getByRole("button", { name: "Link Orders arrive → Packing" })
    .click();
  const form = details(page);
  const movedBy = form.getByLabel("Moved by", { exact: true });
  await expect(form.getByLabel("Capacity")).toBeVisible();
  await movedBy.selectOption("A conveyor");
  await expect(form.getByLabel("Capacity")).toHaveCount(0);
  await expect(form.getByLabel("Speed")).toHaveValue("0.5 m/s");
  await form.getByLabel("Distance", { exact: true }).selectOption("Typed");
  await form.getByLabel("Length", { exact: true }).fill("6 m");
  await page.keyboard.press("Enter");
  await expect(form.getByText("10 entities fit on it at once.")).toBeVisible();
  await form.getByLabel("Room for each entity").fill("1.5 m");
  await page.keyboard.press("Enter");
  await expect(form.getByText("4 entities fit on it at once.")).toBeVisible();
  await finish(page);
  await expect(
    page.getByText(/on it, 4 at most, first one waits/),
  ).toBeVisible();

  await movedBy.selectOption("Nobody, they move by themselves");
  await expect(form.getByLabel("Speed")).toHaveValue("1.2 m/s");
});

test("a full conveyor holds up those before it", async ({ page }) => {
  await open(page, "conveyors");
  await finish(page);
  await page.getByRole("button", { name: "Output", exact: true }).click();
  await page.getByRole("button", { name: "Link Medium? → Pack large" }).click();
  await expect(page.getByRole("log", { name: "Output" })).toContainText(
    "cannot go on yet",
  );
});
