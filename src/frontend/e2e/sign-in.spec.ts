import { expect, test } from "@playwright/test";

import { answerApi } from "./api";
import { scrollsSideways } from "./marks";

// The sign-in page (VEY-213): the brand side beside the form from 900 px, a band above it on phones.
test.describe("The sign-in page", () => {
  for (const theme of ["light", "dark"] as const) {
    test(`shows the brand side and the form in the ${theme} theme`, async ({ page }, testInfo) => {
      await page.emulateMedia({ colorScheme: theme });
      await answerApi(page, { look: "forecast", signIn: "code" });
      await page.goto("/");

      const brand = page.getByRole("complementary", { name: "About Veyra" });
      const heading = page.getByRole("heading", { name: "Welcome back" });

      await expect(heading).toBeVisible();
      await expect(brand.getByText("Fix faster.")).toBeVisible();
      expect(await scrollsSideways(page)).toBe(false);

      const side = await brand.boundingBox();
      const title = await heading.boundingBox();

      if (!side || !title) {
        throw new Error("The brand side and the heading are both on screen.");
      }
      const stacked = testInfo.project.name === "phone";

      // Beside the form on desktops and a landscape tablet; above it, as a band, below 900 px.
      if (stacked) {
        expect(side.y + side.height).toBeLessThanOrEqual(title.y);
        await expect(brand.getByText("Logs · Metrics · Traces · Incidents · Alerts")).toBeHidden();
      } else {
        expect(side.x + side.width).toBeLessThanOrEqual(title.x);
        await expect(brand.getByText("Logs · Metrics · Traces · Incidents · Alerts")).toBeVisible();
      }

      await testInfo.attach(`sign-in-${theme}`, { body: await page.screenshot(), contentType: "image/png" });
    });
  }

  test("reaches every control by keyboard and shows the password on request", async ({ page }) => {
    await answerApi(page, { look: "forecast", signIn: "code" });
    await page.goto("/");

    await page.getByLabel("Email").focus();
    await page.keyboard.type("ana@example.com");
    await page.keyboard.press("Tab");
    await page.keyboard.type("correct horse");
    await page.keyboard.press("Tab");

    const reveal = page.getByRole("button", { name: "Show password" });

    await expect(reveal).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByLabel("Password", { exact: true })).toHaveAttribute("type", "text");
    await expect(reveal).toHaveAttribute("aria-pressed", "true");

    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: "Sign in" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { name: "Enter your code" })).toBeVisible();
  });
});
