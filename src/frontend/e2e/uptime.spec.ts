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
      await page.goto("/checks");

      const figures = page.getByRole("region", { name: "Figures" });
      await expect(figures.getByRole("button", { name: "Show the checks that are down" })).toHaveText("1");

      // The heading row, then the checks, down first.
      const rows = page.getByRole("region", { name: "Checks" }).getByRole("row");
      await expect(rows).toHaveCount(6);
      await expect(rows.nth(1)).toContainText("Shop");
      await expect(rows.nth(1)).toContainText("Down");

      if (testInfo.project.name !== "phone") {
        await expect(
          page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: /^Checks/ }),
        ).toHaveAttribute("aria-current", "page");
      }

      expect(await scrollsSideways(page)).toBe(false);
    });
  }

  test("the Overview's tile keeps its counts clear of its header", async ({ page }) => {
    await answerApi(page, { look: "console", view: "advanced" });
    await page.goto("/");
    await page.evaluate(async () => {
      await fetch("/api/v1/overview/layout", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tiles: [{ tile: "uptime", size: "tall" }] }),
      });
    });
    await page.goto("/");

    const tile = page.getByRole("region", { name: "Uptime checks" });
    await expect(tile.getByText("Down", { exact: true })).toBeVisible();
    const header = await tile.locator("header").first().boundingBox();
    const counts = await tile.locator(".ov-up-counts").boundingBox();
    expect(header && counts && counts.y - (header.y + header.height)).toBeGreaterThanOrEqual(10);
  });

  test("narrows the list to the down checks on the server", async ({ page }) => {
    await answerApi(page, { look: "console" });
    await page.goto("/checks");

    await page.getByRole("button", { name: "Show the checks that are down" }).click();

    await expect(page).toHaveURL(/state=down/);
    await expect(page.getByRole("region", { name: "Checks" }).getByRole("row")).toHaveCount(2);
  });

  test("opens a down check with what needs you, and its outages in the Advanced view", async ({ page }) => {
    await answerApi(page, { look: "console" });
    await page.goto(`/checks/${shopCheck.id}`);

    await expect(page.getByRole("heading", { level: 1, name: "Shop" })).toBeVisible();
    await expect(page.getByRole("region", { name: "What needs you" })).toContainText("Status 503");
    await expect(page.getByRole("region", { name: "Response time" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Pin" })).toBeVisible();
    expect(await scrollsSideways(page)).toBe(false);

    await page.getByRole("navigation", { name: "Areas" }).getByRole("link", { name: "Outages" }).click();
    await expect(page).toHaveURL(new RegExp(`/checks/${shopCheck.id}/outages`));
    await expect(page.getByRole("region", { name: "Outages" })).toContainText("still down");
    // The page scrolls itself inside the Console's frame, as every screen does, so nothing below the window is cut off.
    await page.getByRole("heading", { level: 1, name: "Shop" }).hover();
    await page.mouse.wheel(0, 5000);
    await expect(page.getByRole("region", { name: "Outages" })).toBeInViewport();

    expect(await scrollsSideways(page)).toBe(false);
  });

  test("keeps a check's page to its fundamentals in the Simple view", async ({ page }) => {
    await answerApi(page, { look: "console", view: "simple" });
    await page.goto(`/checks/${shopCheck.id}`);

    await expect(page.getByRole("region", { name: "Figures" })).toBeVisible();
    await expect(page.getByRole("region", { name: "Outages" })).toBeHidden();
    await expect(page.getByRole("region", { name: "Recent runs" })).toBeHidden();
  });

  test("adds a check from the side panel", async ({ page }) => {
    await answerApi(page, { look: "console" });
    await page.goto("/checks");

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

test.describe("Uptime checks on what they watch (VEY-150)", () => {
  for (const theme of ["light", "dark"] as const) {
    test(`a service's page lists its checks, and a check links back to it, ${theme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: theme });
      await answerApi(page, { look: "console" });
      await page.goto("/services/shop-web/checks?environment=production");

      const checks = page.getByRole("region", { name: "Uptime checks" });
      await expect(checks.getByRole("listitem")).toHaveCount(1);
      await expect(checks.getByRole("listitem")).toContainText("Shop");
      expect(await scrollsSideways(page)).toBe(false);

      await checks.getByRole("link", { name: /Shop/ }).click();
      await expect(page.getByRole("heading", { level: 1, name: "Shop" })).toBeVisible();

      await page.getByRole("link", { name: "shop-web", exact: true }).click();
      await expect(page.getByRole("heading", { level: 1, name: "shop-web" })).toBeVisible();
    });
  }

  test("a host's page lists its Windows service, and a service without checks offers one", async ({ page }) => {
    await answerApi(page, { look: "console" });
    await page.goto("/hosts/win-01/checks");

    await expect(page.getByRole("region", { name: "Uptime checks" }).getByRole("listitem")).toContainText(
      "Print spooler",
    );

    await page.goto("/services/payments-gateway/checks?environment=production");
    const empty = page.getByRole("region", { name: "Uptime checks" });
    await expect(empty).toContainText("No uptime check watches the service payments-gateway.");

    await empty.getByRole("link", { name: "Add a check" }).click();
    const panel = page.getByRole("dialog", { name: "Add a check" });
    await expect(panel.getByLabel("Service name")).toHaveValue("payments-gateway");
    expect(await scrollsSideways(page)).toBe(false);
  });
});
