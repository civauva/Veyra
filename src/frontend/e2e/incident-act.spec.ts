import { expect, test, type Page } from "@playwright/test";

import { answerApi } from "./api";

/** Whether the page is wider than the window. */
async function scrollsSideways(page: Page): Promise<boolean> {
  return page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
}

test.describe("Acknowledge and ignore from a message (ADR 0064)", () => {
  for (const scheme of ["light", "dark"] as const) {
    test(`asks once, acknowledges, and Back does not ask again, in the ${scheme} theme`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await answerApi(page, { look: "console" });
      await page.goto("/incidents");
      await page.goto("/incidents/inc-42?act=acknowledge");

      const card = page.getByRole("region", { name: "Acknowledge INC-42?" });
      await expect(card).toBeVisible();
      await expect(card).toBeInViewport();
      expect(await scrollsSideways(page)).toBe(false);

      // Focus starts on the question, so the next Tab reaches its button.
      await expect(card).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(card.getByRole("button", { name: "Acknowledge" })).toBeFocused();
      await page.keyboard.press("Enter");

      await expect(page.getByText(/^You acknowledged INC-42\./)).toBeVisible();
      await expect(card).toBeHidden();
      await expect(page).not.toHaveURL(/act=/);
      await expect(page.getByText("Acknowledged by Lena Admin")).toBeVisible();

      await page.goBack();
      await expect(page).toHaveURL(/\/incidents$/);
    });
  }

  test("ignores an incident's alerts for an hour, and it goes quiet", async ({ page }) => {
    await answerApi(page, { look: "console" });
    await page.goto("/incidents/inc-42?act=ignore");

    const card = page.getByRole("region", { name: "Ignore INC-42's alerts for 1 hour?" });
    await card.getByRole("button", { name: "Ignore for 1 hour" }).click();

    await expect(page.getByText(/^INC-42's alerts are ignored for 1 hour\./)).toBeVisible();
    await expect(page.getByText(/^Quiet since \d\d:\d\d · resolves at \d\d:\d\d/)).toBeVisible();
    await expect(page).not.toHaveURL(/act=/);
  });

  for (const look of ["console", "forecast"] as const) {
    for (const scheme of ["light", "dark"] as const) {
      test(`marks a quiet incident in the list of the ${look} look, in the ${scheme} theme`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: scheme });
        await answerApi(page, { look });
        await page.goto("/incidents/inc-42?act=ignore");
        await page
          .getByRole("region", { name: "Ignore INC-42's alerts for 1 hour?" })
          .getByRole("button", { name: "Ignore for 1 hour" })
          .click();
        await expect(page.getByText(/^INC-42's alerts are ignored for 1 hour\./)).toBeVisible();

        await page.goto("/incidents");
        const mark = page.getByText(/^Quiet · resolves at \d\d:\d\d$/);
        await expect(mark).toHaveCount(1);
        await expect(mark).toBeVisible();

        // The question mark beside it says what quiet means, from the keyboard too.
        const help = page.getByRole("button", { name: "What Quiet means" });
        await help.focus();
        await expect(page.getByRole("tooltip")).toContainText("resolves on its own");
        expect(await scrollsSideways(page)).toBe(false);
      });
    }
  }

  test("says Not now without changing anything", async ({ page }) => {
    await answerApi(page, { look: "console" });
    await page.goto("/incidents/inc-42?act=ignore");

    const card = page.getByRole("region", { name: "Ignore INC-42's alerts for 1 hour?" });
    await card.getByRole("button", { name: "Not now" }).click();

    await expect(card).toBeHidden();
    await expect(page).not.toHaveURL(/act=/);
    await expect(page.getByText(/^Quiet since/)).toBeHidden();
  });

  test("tells a Viewer why they cannot", async ({ page }) => {
    await answerApi(page, { look: "console", as: "limited" });
    await page.goto("/incidents/inc-42?act=acknowledge");

    const card = page.getByRole("region", { name: "You cannot acknowledge INC-42" });
    await expect(card).toBeVisible();
    await expect(card).toContainText("take an Editor or Admin");
    await expect(card.getByRole("button", { name: "Acknowledge" })).toHaveCount(0);
    expect(await scrollsSideways(page)).toBe(false);
  });

  test("shows a quiet incident's line in the forecast look's plain page too", async ({ page }) => {
    await answerApi(page, { look: "forecast" });
    await page.goto("/incidents/inc-43");

    await expect(page.getByText("Quiet since 10:42 · resolves at 10:47")).toBeVisible();
    const messages = page.getByRole("region", { name: "Messages" });
    await expect(messages).toContainText("Not sent: resolved within the wait.");
    expect(await scrollsSideways(page)).toBe(false);
  });
});
