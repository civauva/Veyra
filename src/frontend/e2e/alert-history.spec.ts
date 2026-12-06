import { expect, test, type Page } from "@playwright/test";

import { openDiskFilling, resolvedLatency } from "../src/alerts/testAlerts";
import { answerApi } from "./api";
import { onDesktop } from "./sizes";

/** Whether the page, or the screen's own scrolling area, is wider than the window. */
async function scrollsSideways(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const screen = document.querySelector(".alert-screen");

    return (
      document.documentElement.scrollWidth > window.innerWidth ||
      (screen !== null && screen.scrollWidth > screen.clientWidth)
    );
  });
}

test.describe("Alerts screen", () => {
  test("lays out the counts, the weather log, the list, and the rules for the screen size", async ({
    page,
  }, testInfo) => {
    await answerApi(page, { look: "forecast" });
    await page.goto("/alerts");

    await expect(page.getByRole("heading", { level: 1, name: "Alerts" })).toBeVisible();
    await expect(page.getByText(/2 alerts are open\. 23 alerts in the last 30 days/)).toBeVisible();
    await expect(page.getByRole("region", { name: "Weather log · last 30 days" }).getByRole("listitem")).toHaveCount(
      30,
    );
    await expect(page.getByRole("region", { name: "Today" }).getByRole("link")).toHaveCount(3);
    expect(await scrollsSideways(page)).toBe(false);

    const list = await page.getByRole("region", { name: "Alert list" }).boundingBox();
    const rules = await page.getByRole("complementary", { name: "Built-in rules" }).boundingBox();

    if (onDesktop(testInfo)) {
      // The rules stand beside the list.
      expect(rules?.x ?? 0).toBeGreaterThan((list?.x ?? 0) + (list?.width ?? 0));
    } else {
      // One column: the rules below the list.
      expect(rules?.y ?? 0).toBeGreaterThan((list?.y ?? 0) + (list?.height ?? 0) - 1);
    }
  });

  test("draws each alert's span centred on its day's track, with nothing else beside it", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name === "phone", "Phones leave the span out of the row.");
    await answerApi(page, { look: "forecast" });
    await page.goto("/alerts");
    await expect(page.getByRole("region", { name: "Today" }).getByRole("link")).toHaveCount(3);
    // The spans are drawn after the rows; read them only once they are there.
    await expect(page.locator(".alert-line-span i").first()).toBeVisible();

    // Styles of other screens share the page: the Users screen's "live" dot once moved these bars and drew on them.
    const bars = await page.evaluate(() =>
      [...document.querySelectorAll(".alert-line-span i")].map((bar) => {
        const span = bar.parentElement as HTMLElement;
        const track = getComputedStyle(span, "::before");
        const box = bar.getBoundingClientRect();

        return {
          offCentre:
            box.top -
            span.getBoundingClientRect().top +
            box.height / 2 -
            (parseFloat(track.top) + parseFloat(track.height) / 2),
          before: getComputedStyle(bar, "::before").content,
        };
      }),
    );

    expect(bars.length).toBeGreaterThan(0);
    expect(bars.filter((bar) => Math.abs(bar.offCentre) > 0.5 || bar.before !== "none")).toEqual([]);
  });

  test("keeps the filters in the address", async ({ page }) => {
    await answerApi(page, { look: "forecast" });
    await page.goto("/alerts");
    await expect(page.getByRole("region", { name: "Today" })).toBeVisible();

    await page.getByRole("button", { name: /^Resolved/ }).click();
    await page.getByRole("button", { name: /Disk filling/ }).click();

    await expect(page).toHaveURL(/\/alerts\?state=resolved&rule=disk-filling$/);
    await expect(page.getByRole("button", { name: /^Resolved/ })).toHaveAttribute("aria-pressed", "true");
  });

  test("opens a day's alerts from the weather log and clears the pick with its chip", async ({ page }) => {
    await answerApi(page, { look: "forecast" });
    await page.goto("/alerts");

    const log = page.getByRole("region", { name: "Weather log · last 30 days" });
    const day = log.getByRole("link", { name: /Click to list that day's alerts/ }).last();
    const asked = page.waitForRequest(
      (request) => request.url().includes("/api/v1/alerts?") && /[?&]day=\d{4}-\d{2}-\d{2}/.test(request.url()),
    );
    await day.click();
    await asked;
    await expect(page).toHaveURL(/[?&]day=\d{4}-\d{2}-\d{2}/);

    const chip = page.getByRole("button", { name: /^Clear the pick/ }).first();
    await expect(chip).toBeVisible();
    expect(await scrollsSideways(page)).toBe(false);

    await chip.click();
    await expect(page).not.toHaveURL(/day=/);
  });

  test("leads from a row to the alert's details and back", async ({ page }) => {
    await answerApi(page, { look: "forecast" });
    await page.goto("/alerts");

    await page.getByRole("link", { name: /Disk \/ on web-01 is full in 9 days/ }).click();

    await expect(page.getByRole("heading", { level: 1, name: "Disk / on web-01 is full in 9 days" })).toBeVisible();
    await page.getByRole("navigation", { name: "Where you are" }).getByRole("link", { name: "Alerts" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Alerts" })).toBeVisible();
  });

  test("is reached from the main navigation with the keyboard", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === "phone", "On phones the main navigation waits in the drawer.");
    await answerApi(page, { look: "forecast" });
    await page.goto("/");

    await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Alerts" }).focus();
    await page.keyboard.press("Enter");

    await expect(page.getByRole("heading", { level: 1, name: "Alerts" })).toBeVisible();
  });

  test("works in the dark theme", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await answerApi(page, { look: "forecast" });
    await page.goto("/alerts");
    await expect(page.getByRole("region", { name: "Today" })).toBeVisible();

    const colour = await page.locator(".alerts-hero h1").evaluate((title) => getComputedStyle(title).color);

    expect(colour).toBe("rgb(255, 255, 255)");
  });
});

test.describe("Metric alert details", () => {
  test("shows a disk alert's forecast and the host's disks without scrolling sideways", async ({ page }) => {
    await answerApi(page, { look: "forecast" });
    await page.goto(`/alerts/${openDiskFilling.id}`);

    await expect(page.getByRole("heading", { level: 1, name: "Disk / on web-01 is full in 9 days" })).toBeVisible();
    await expect(page.getByRole("img", { name: /^Disk \/ in use: in use/ })).toBeVisible();
    await expect(page.getByRole("region", { name: "Disks of web-01" }).getByRole("listitem")).toHaveCount(3);
    expect(await scrollsSideways(page)).toBe(false);

    const chart = await page.locator(".alert-chart [data-instrument] svg").first().boundingBox();
    const panel = await page.locator(".alert-chart").first().boundingBox();
    expect(chart?.width ?? 0).toBeGreaterThan((panel?.width ?? 0) - 60);
  });

  test("shows a latency alert's durations and its slowest routes in clear skies", async ({ page }) => {
    await answerApi(page, { look: "forecast" });
    await page.goto(`/alerts/${resolvedLatency.id}`);

    await expect(page.getByRole("heading", { level: 1, name: "checkout-web is back to p95 420 ms" })).toBeVisible();
    await expect(page.getByRole("img", { name: /^Request duration: p95/ })).toBeVisible();
    await expect(page.getByRole("table").getByRole("row")).toHaveCount(4);
    await expect(page.locator(".shell")).toHaveClass(/scene-clear/);
    expect(await scrollsSideways(page)).toBe(false);
  });
});
