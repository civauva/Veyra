import { expect, test } from "@playwright/test";

import { databasesList } from "../src/resources/testResources";
import { answerApi } from "./api";

test.describe("Open the only item directly (VEY-202)", () => {
  test("switched on in Account, a menu list of one server opens the server, and Back skips the list", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name === "phone", "The phone's menu is a drawer; the choice is the same.");
    await answerApi(page, { look: "console", view: "advanced" });
    // The only database server the person may see.
    const [only] = databasesList.items;
    await page.route("**/api/v1/resources/databases*", (route) =>
      route.fulfill({ json: { ...databasesList, items: [only], total: 1, next: null } }),
    );
    await page.goto("/account");

    const choice = page.getByRole("switch", { name: "Open the only item directly" });
    await expect(choice).toHaveAttribute("aria-checked", "false");
    const kept = page.waitForRequest(
      (request) => request.url().includes("/api/v1/account/only-item") && request.method() === "PUT",
    );
    await choice.click();
    expect((await kept).postDataJSON()).toEqual({ open: true });
    await expect(choice).toHaveAttribute("aria-checked", "true");
    await page.screenshot({ path: testInfo.outputPath("account-lists.png"), fullPage: true });

    await page
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { name: /^Databases/ })
      .click();
    const server = `/databases/${encodeURIComponent(only?.engine ?? "")}/${encodeURIComponent(only?.server ?? "")}`;
    await page.waitForURL((url) => url.pathname === server);
    await expect(page.getByRole("heading", { level: 1, name: only?.server })).toBeVisible();
    // It starts afresh, as a page opened from the menu: no way back to a list never shown.
    await expect(page.getByRole("navigation", { name: "Where you are" }).locator(".came-from")).toHaveCount(0);

    await page.goBack();
    await expect(page).toHaveURL(/\/account/);
  });

  test("lists the only item while the choice is off", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === "phone", "The phone's menu is a drawer; the choice is the same.");
    await answerApi(page, { look: "console", view: "advanced" });
    const [only] = databasesList.items;
    await page.route("**/api/v1/resources/databases*", (route) =>
      route.fulfill({ json: { ...databasesList, items: [only], total: 1, next: null } }),
    );
    await page.goto("/account");

    await page
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { name: /^Databases/ })
      .click();

    await expect(page).toHaveURL(/\/databases(\?|$)/);
    await expect(page.getByRole("heading", { level: 1, name: "Databases" })).toBeVisible();
  });
});
