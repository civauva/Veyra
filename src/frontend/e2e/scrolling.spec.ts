import { expect, test } from "@playwright/test";

import { answerApi } from "./api";

// Both looks hold the screen in a frame the window's height that hides what overflows, so every screen scrolls
// itself (VEY-265). These screens once forgot to and were cut off below the window, on a phone above all; the test
// scrolls each as a person does, with the wheel, since a script could still move a frame that only hides.
const screens = [
  "/front-ends",
  "/advice",
  "/audit",
  "/integrations/sqlserver/s1",
  "/jobs/job-customersync/runs",
  "/settings?section=Logs",
  "/incidents/inc-42?act=ignore",
];

test.describe("Every screen scrolls to its end", () => {
  for (const look of ["console", "forecast"] as const) {
    test(`in the ${look === "console" ? "Console" : "Forecast"} look`, async ({ page }) => {
      for (const screen of screens) {
        await answerApi(page, { look, view: "advanced" });
        await page.goto(screen);
        const root = page.locator("main").first();
        await expect(root).toBeVisible();
        await expect(root.locator("h1").first()).toBeVisible();

        const size = page.viewportSize() ?? { width: 390, height: 844 };
        await page.mouse.move(size.width / 2, size.height - 40);
        for (let turn = 0; turn < 10; turn++) {
          await page.mouse.wheel(0, 3000);
        }

        await expect
          .poll(
            () =>
              root.evaluate((element) => {
                // The screen itself ends inside the window, and its last part is scrolled into it.
                const last = element.lastElementChild ?? element;
                const bottom = Math.max(element.getBoundingClientRect().bottom, last.getBoundingClientRect().bottom);
                return Math.round(bottom - window.innerHeight);
              }),
            { message: `${screen} reaches its end` },
          )
          .toBeLessThanOrEqual(1);
      }
    });
  }
});
