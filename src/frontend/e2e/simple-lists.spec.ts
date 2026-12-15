import { expect, test } from "@playwright/test";

import { answerApi } from "./api";

/**
 * The lists in Simple, with things that need you (ADR 0082). Each builds its reading for the Assistant anew on every
 * draw; the Assistant must take an equal reading as the same, or the page draws itself without end and crashes
 * (VEY-260).
 */
test.describe("Simple lists open with things that need you (VEY-260)", () => {
  for (const path of ["/services", "/databases", "/hosts", "/containers"]) {
    test(`${path} opens without an error`, async ({ page }) => {
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await answerApi(page, { look: "console", view: "simple", troubled: true });

      await page.goto(path);

      await expect(page.getByRole("main")).toBeVisible();
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      expect(errors).toEqual([]);
    });
  }
});
