import { expect, test, type Page } from "@playwright/test";

import type { DisplayName } from "../src/api/types";
import { answerApi } from "./api";

const server = "/databases/microsoft.sql_server/sql-prod-01";

/** Answers the display names as the server would, keeping what the page sets for the rest of the test (ADR 0072). */
async function answerDisplayNames(page: Page): Promise<DisplayName[]> {
  const names: DisplayName[] = [];

  await page.route("**/api/v1/display-names", async (route) => {
    const request = route.request();

    if (request.method() === "PUT") {
      const body = request.postDataJSON() as DisplayName;
      const kept = names.findIndex((one) => one.kind === body.kind && one.name === body.name);

      if (kept >= 0) {
        names.splice(kept, 1);
      }

      if (body.displayName?.trim()) {
        names.push({ ...body, displayName: body.displayName.trim() });

        return route.fulfill({ json: body });
      }

      return route.fulfill({ status: 204 });
    }

    return route.fulfill({ json: { items: names } });
  });

  return names;
}

/** Whether anything sticks out of the window sideways. */
async function scrollsSideways(page: Page): Promise<boolean> {
  return page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
}

/**
 * Editing a thing from its page (ADR 0072): an Admin opens the sheet over a SQL Server's page, gives it a display name
 * that then heads the page, and finds its connection in the sheet, at every size and in both themes.
 */
test.describe("Edit a thing from its page (ADR 0072)", () => {
  for (const scheme of ["light", "dark"] as const) {
    test(`gives a server a display name and shows its connection, ${scheme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await answerApi(page, { look: "console", view: "simple" });
      const names = await answerDisplayNames(page);
      await page.goto(server);

      await expect(page.getByRole("heading", { level: 1, name: "sql-prod-01" })).toBeVisible();
      await page.getByRole("button", { name: "Edit", exact: true }).click();

      const sheet = page.getByRole("dialog", { name: "Edit SQL Server sql-prod-01" });
      await expect(sheet).toBeVisible();
      await expect(page).toHaveURL(/[?&]edit=name/);
      expect(await scrollsSideways(page)).toBe(false);

      await sheet.getByRole("textbox", { name: /Display name/ }).fill("Orders database");
      await sheet.getByRole("button", { name: "Save changes" }).click();

      await expect(sheet).toBeHidden();
      await expect(page.getByRole("heading", { level: 1, name: "Orders database" })).toBeVisible();
      await expect(page.getByTitle("Its name in telemetry")).toContainText("sql-prod-01");
      expect(names).toEqual([
        { kind: "database", name: "microsoft.sql_server sql-prod-01", displayName: "Orders database" },
      ]);

      // The sheet opens from the address too, on the tab it names, so Back and links reach it.
      await page.goto(`${server}?edit=connection`);
      const again = page.getByRole("dialog", { name: "Edit Orders database" });
      await expect(again.getByRole("tab", { name: "Connection" })).toHaveAttribute("aria-selected", "true");
      await expect(again.getByRole("textbox", { name: /Name in Veyra/ })).toHaveAttribute("readonly", "");
      await expect(again.getByRole("textbox", { name: "Address" })).not.toBeEmpty();
      expect(await scrollsSideways(page)).toBe(false);

      await page.keyboard.press("Escape");
      await expect(again).toBeHidden();
      await expect(page).not.toHaveURL(/edit=/);
    });
  }

  test("opens with the key E", async ({ page }) => {
    await answerApi(page, { look: "console", view: "simple" });
    await answerDisplayNames(page);
    await page.goto(server);
    await expect(page.getByRole("heading", { level: 1, name: "sql-prod-01" })).toBeVisible();

    await page.keyboard.press("e");

    await expect(page.getByRole("dialog", { name: "Edit SQL Server sql-prod-01" })).toBeVisible();
  });
});
