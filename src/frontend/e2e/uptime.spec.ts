import { expect, test, type Page } from "@playwright/test";

import { answerApi } from "./api";
import { shopCheck } from "../src/uptime/testUptime";

/** Whether the page, or any screen's own scrolling area, is wider than the window. */
async function scrollsSideways(page: Page): Promise<boolean> {
  return page.evaluate(
    () =>
      document.documentElement.scrollWidth > window.innerWidth ||
      [...document.querySelectorAll("main")].some((main) => main.scrollWidth > main.clientWidth + 1),
  );
}

test.describe("Uptime checks (ADR 0049)", () => {
  for (const theme of ["light", "dark"] as const) {
    test(`lists the checks down first without scrolling sideways, ${theme}`, async ({ page }, testInfo) => {
      await page.emulateMedia({ colorScheme: theme });
      await answerApi(page, { look: "console" });
      await page.goto("/uptime");

      const figures = page.getByRole("region", { name: "Figures" });
      await expect(figures.getByRole("button", { name: "Show the checks that are down" })).toHaveText("1");

      const rows = page.getByRole("region", { name: "Checks" }).getByRole("listitem");
      await expect(rows).toHaveCount(5);
      await expect(rows.first()).toContainText("Shop");
      await expect(rows.first()).toContainText("Down");

      if (testInfo.project.name !== "phone") {
        await expect(
          page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Uptime" }),
        ).toHaveAttribute("aria-current", "page");
      }

      expect(await scrollsSideways(page)).toBe(false);
    });
  }

  test("narrows the list to the down checks on the server", async ({ page }) => {
    await answerApi(page, { look: "console" });
    await page.goto("/uptime");

    await page.getByRole("button", { name: "Show the checks that are down" }).click();

    await expect(page).toHaveURL(/state=down/);
    await expect(page.getByRole("region", { name: "Checks" }).getByRole("listitem")).toHaveCount(1);
  });

  test("opens a down check with what needs you, and its outages in the Advanced view", async ({ page }) => {
    await answerApi(page, { look: "console" });
    await page.goto(`/uptime/${shopCheck.id}`);

    await expect(page.getByRole("heading", { level: 1, name: "Shop" })).toBeVisible();
    await expect(page.getByRole("region", { name: "What needs you" })).toContainText("Status 503");
    await expect(page.getByRole("region", { name: "Response time" })).toBeVisible();
    await expect(page.getByRole("region", { name: "Outages" })).toContainText("still down");

    expect(await scrollsSideways(page)).toBe(false);
  });

  test("keeps a check's page to its fundamentals in the Simple view", async ({ page }) => {
    await answerApi(page, { look: "console", view: "simple" });
    await page.goto(`/uptime/${shopCheck.id}`);

    await expect(page.getByRole("region", { name: "Figures" })).toBeVisible();
    await expect(page.getByRole("region", { name: "Outages" })).toBeHidden();
    await expect(page.getByRole("region", { name: "Recent runs" })).toBeHidden();
  });

  test("adds a check from the side panel", async ({ page }) => {
    await answerApi(page, { look: "console" });
    await page.goto("/uptime");

    await page.getByRole("button", { name: "Add a check", exact: true }).click();
    const panel = page.getByRole("dialog", { name: "Add a check" });
    await panel.getByText("TCP port").click();
    await panel.getByLabel("Name").fill("Orders database");
    await panel.getByLabel("Host and port").fill("db-01:5432");

    const sent = page.waitForRequest(
      (request) => request.url().endsWith("/api/v1/uptime/checks") && request.method() === "POST",
    );
    await panel.getByRole("button", { name: "Add the check" }).click();

    expect((await sent).postDataJSON()).toMatchObject({ kind: "tcp", target: "db-01:5432" });
    await expect(panel).toBeHidden();
    expect(await scrollsSideways(page)).toBe(false);
  });
});
