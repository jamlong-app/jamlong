import { lessons } from "@jamlong/learn";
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

const panel = (page: Page) => page.getByRole("region", { name: "Lesson" });
const next = (page: Page) =>
  panel(page).getByRole("button", { name: "Next", exact: true });

for (const lesson of lessons) {
  test(`"${lesson.title}" can be finished with the help it offers`, async ({
    page,
  }) => {
    await page.goto(`/?lesson=${lesson.id}`);
    for (const step of lesson.steps) {
      await expect(panel(page)).toContainText(step.title);
      await expect(next(page)).toHaveCount(0);
      if (step.question) {
        const right = step.question.options.find((option) => option.right);
        await panel(page).getByRole("button", { name: right?.text }).click();
      } else {
        await panel(page).getByRole("button", { name: "Do it for me" }).click();
      }
      await next(page).click();
    }
    await expect(panel(page)).toContainText("You finished this lesson");
  });
}

test("lesson 1 by hand, left in the middle and taken up again", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Take the first lesson" }).click();
  await page.locator('.tile[data-tour="source"]').click();
  await next(page).click();
  await page.getByRole("button", { name: "Add the next object after" }).click();
  await page.getByRole("menuitem", { name: "Service" }).click();
  await expect(next(page)).toBeVisible();

  await page.waitForTimeout(500);
  await page.reload();
  await expect(panel(page)).toContainText("Step 2 of 6");
  await next(page).click();
  await panel(page).getByRole("button", { name: "Give me a hint" }).click();
  await expect(panel(page)).toContainText("choose Sink");
  await page.locator(".plate").filter({ hasText: "Service" }).click();
  await page
    .getByRole("button", { name: "Add the next object after Service" })
    .click();
  await page.getByRole("menuitem", { name: "Sink" }).click();
  await next(page).click();
  await page.getByRole("button", { name: "Run", exact: true }).last().click();
  await next(page).click();
  await page.getByRole("button", { name: "Fast-forward" }).click();
  await next(page).click();
  await page.locator(".plate").filter({ hasText: "Service" }).click();
  await page.getByLabel("Capacity", { exact: true }).fill("2");
  await expect(next(page)).toHaveCount(0);
  await page.getByRole("button", { name: "Fast-forward" }).click();
  await next(page).click();
  await expect(panel(page)).toContainText("You finished this lesson");
});

test("a lesson or a shared model never loses the learner's own", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open starter model" }).click();
  await page.waitForTimeout(500);
  await page.goto("/?lesson=first-queue");
  // It has a model of its own, and is only there while that is in front.
  await expect(panel(page)).toBeVisible();
  await expect(page.locator(".plate")).toHaveCount(0);
  await page.getByRole("tab", { name: "Single server" }).click();
  await expect(panel(page)).toHaveCount(0);
  await expect(page.locator(".plate")).toHaveCount(3);
  await page.locator(".model.front + .model").click();
  await expect(panel(page)).toContainText("Step 1");
  await panel(page).getByRole("button", { name: "Leave the lesson" }).click();
  await expect(panel(page)).toHaveCount(0);
  await expect(page).toHaveURL("/");
});
