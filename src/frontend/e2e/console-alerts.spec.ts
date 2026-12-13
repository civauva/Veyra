import { expect, test } from "@playwright/test";

import { openAgentLoss, openMemoryLow, openCritical, resolvedLatency } from "../src/alerts/testAlerts";
import { answerApi } from "./api";

test.describe("Console Alerts (VEY-73)", () => {
  test("lists the alerts as a table without the weather, and filters on the server", async ({ page }) => {
    await answerApi(page, { look: "console" });
    await page.goto("/alerts");

    await expect(page.getByRole("heading", { level: 1, name: /^Alerts/ })).toBeVisible();
    await expect(page.getByRole("region", { name: "Alerts per day" })).toBeVisible();
    await expect(page.getByRole("region", { name: "Built-in rules" })).toBeVisible();
    await expect(page.getByText("Weather log")).toHaveCount(0);

    const list = page.getByRole("region", { name: "Alert list" });
    await expect(list.getByRole("link").first()).toBeVisible();

    const asked = page.waitForRequest(
      (request) => request.url().includes("/api/v1/alerts?") && request.url().includes("state=open"),
    );
    await list.getByRole("button", { name: /^Open/ }).click();
    await asked;
    await expect(page).toHaveURL(/state=open/);

    const sideways = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(sideways).toBe(false);
  });

  test("gives the list the whole width and lays the rules out as cards under it (VEY-219)", async ({ page }) => {
    await page.addInitScript(() => localStorage.getItem("veyra.view") ?? localStorage.setItem("veyra.view", "simple"));
    await answerApi(page, { look: "console" });
    await page.goto("/alerts");

    const list = page.getByRole("region", { name: "Alert list" });
    const band = page
      .getByRole("region", { name: "Alerts per day" })
      .locator("xpath=ancestor::*[contains(@class,'cn-band')]");
    await expect(list.getByRole("link").first()).toBeVisible();
    await expect(page.getByRole("region", { name: "Built-in rules" })).toHaveCount(0);
    // Simple leaves no empty column beside the list: it is as wide as the figures above it.
    const simpleList = await list.boundingBox();
    const simpleBand = await band.boundingBox();
    expect(Math.abs((simpleList?.width ?? 0) - (simpleBand?.width ?? 0))).toBeLessThan(2);

    await page.evaluate(() => localStorage.setItem("veyra.view", "advanced"));
    await page.reload();

    const rules = page.getByRole("region", { name: "Built-in rules" });
    const cards = rules.getByRole("link");
    await expect(cards.first()).toBeVisible();
    const listBox = await list.boundingBox();
    const rulesBox = await rules.boundingBox();
    // The rules sit under the list, as wide as it.
    expect(rulesBox?.y ?? 0).toBeGreaterThan((listBox?.y ?? 0) + (listBox?.height ?? 0) - 1);
    expect(Math.abs((rulesBox?.width ?? 0) - (listBox?.width ?? 0))).toBeLessThan(2);

    // Every rule's name stays on one line.
    for (const name of await rules.locator(".cn-rule-name").all()) {
      const box = await name.boundingBox();
      expect(box?.height ?? 0).toBeLessThan(26);
    }

    const sideways = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(sideways).toBe(false);

    await cards.first().click();
    await expect(page).toHaveURL(/\/alerts\/rules\//);
  });

  test("opens a day's alerts from the alerts per day and clears the pick with its chip", async ({ page }) => {
    await answerApi(page, { look: "console" });
    await page.goto("/alerts");

    const days = page.getByRole("region", { name: "Alerts per day" });
    const asked = page.waitForRequest(
      (request) => request.url().includes("/api/v1/alerts?") && /[?&]day=\d{4}-\d{2}-\d{2}/.test(request.url()),
    );
    await days
      .getByRole("link", { name: /Click to list that day's alerts/ })
      .last()
      .click();
    await asked;
    await expect(page.getByRole("heading", { name: "Alerts of the day" })).toBeVisible();

    await page
      .getByRole("button", { name: /^Clear the pick/ })
      .first()
      .click();
    await expect(page).not.toHaveURL(/day=/);
    await expect(page.getByRole("heading", { name: "Alerts of the day" })).toHaveCount(0);
  });

  test("charts the top bar's range and reads the moment under the pointer (VEY-112)", async ({ page }, testInfo) => {
    await answerApi(page, { look: "console", alert: openCritical });
    const asked = page.waitForRequest(
      (request) =>
        request.url().includes(`/api/v1/alerts/${openCritical.id}?`) &&
        request.url().includes("from=2026-11-10T06%3A00%3A00Z"),
    );
    await page.goto(`/alerts/${openCritical.id}?from=2026-11-10T06:00:00Z&to=2026-11-10T08:00:00Z`);
    await asked;

    const chart = page.getByLabel("Error rate: use the arrow keys to read each moment");
    await chart.scrollIntoViewIfNeeded();
    const box = await chart.boundingBox();
    await page.mouse.move((box?.x ?? 0) + (box?.width ?? 0) * 0.6, (box?.y ?? 0) + 100);
    const tip = page.getByRole("status").filter({ hasText: "error rate" });
    await expect(tip).toBeVisible();
    // The levels are zones labelled on the chart, not values of the moment (VEY-236).
    await expect(tip).not.toContainText("critical");
    await expect(page.locator(".ins-guide-label").filter({ hasText: "critical 5%" }).first()).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath("alert-pointer.png") });

    // The alert lies outside the last hour: the screen says so and offers the alert's own time.
    await page.goto(`/alerts/${openCritical.id}?range=1h`);
    const outside = page.getByRole("note").filter({ hasText: "outside the chosen range" });
    await expect(outside).toBeVisible();
    await outside.getByRole("link", { name: "Show the alert's time" }).click();
    await expect(page).toHaveURL(/from=2026-11-10T06%3A28%3A00.000Z&to=2026-11-10T07%3A44%3A00.000Z/);
    await expect(page.getByRole("note").filter({ hasText: "outside the chosen range" })).toHaveCount(0);

    const sideways = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(sideways).toBe(false);
  });

  test("says what an agent losing telemetry wrote and how to fix it, on its host (VEY-94)", async ({ page }) => {
    await answerApi(page, { look: "console", alert: openAgentLoss, view: "simple" });
    await page.goto(`/alerts/${openAgentLoss.id}`);

    await expect(
      page.getByRole("heading", { level: 1, name: /The Veyra agent on web-01 is losing telemetry/ }),
    ).toBeVisible();
    await expect(page.getByText(/may have gaps/)).toBeVisible();
    await expect(page.getByText("Restart-Service veyra-agent", { exact: false }).first()).toBeAttached();

    await page.getByRole("button", { name: "Simple view" }).click();
    await page.getByRole("menuitemradio", { name: /^Advanced/ }).click();
    const wrote = page.getByRole("region", { name: "What the agent wrote" });
    await expect(wrote).toContainText("Refusing data.");

    const sideways = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(sideways).toBe(false);
  });

  test("shows what Veyra saw of a machine low on memory, with the fix, in the Simple view (VEY-106)", async ({
    page,
  }) => {
    await answerApi(page, { look: "console", alert: openMemoryLow, view: "simple" });
    await page.goto(`/alerts/${openMemoryLow.id}`);

    const seen = page.getByRole("region", { name: "What Veyra saw" });
    await expect(seen).toContainText("12 GB of 64 GB");
    await expect(seen).toContainText("110 times");
    await expect(seen).toContainText("Not set");
    await expect(seen).toContainText("came and went within moments");
    await expect(seen.getByText("N'max server memory (MB)', 58368;", { exact: false })).toBeAttached();

    await seen.getByRole("button", { name: "What What Veyra saw means" }).click();
    await expect(page.getByText(/SQL Server trimming its caches for a moment/)).toBeVisible();

    const sideways = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(sideways).toBe(false);
  });

  test("opens the alerts behind a figure from anywhere on its tile (VEY-82)", async ({ page }) => {
    await answerApi(page, { look: "console" });
    await page.goto("/alerts");
    const figures = page.getByRole("region", { name: "Figures" });
    await expect(figures.getByRole("button", { name: "Resolved", exact: true })).toBeVisible();

    const asked = page.waitForRequest(
      (request) => request.url().includes("/api/v1/alerts?") && request.url().includes("state=resolved"),
    );
    // A click on the figure itself, not on its name, opens it too. The name's link covers the tile, so Playwright
    // would see the value as hidden under it: force clicks the spot as a person would.
    await figures
      .locator(".cn-figure", { has: page.getByRole("button", { name: "Resolved", exact: true }) })
      .locator(".cn-figure-value")
      .click({ force: true });
    await asked;
    await expect(page).toHaveURL(/state=resolved/);
  });
  test("keeps the band of an alert opened before the range inside its chart", async ({ page }, testInfo) => {
    const latency = resolvedLatency.latency;

    if (!latency) {
      throw new Error("resolvedLatency has request durations");
    }

    // Opened an hour before the chart's range starts, so its band would begin far left of the plot.
    const longer = { ...resolvedLatency, id: "0193a2b4-0000-7000-8000-000000000099", openedAt: "2026-11-09T20:10:00Z" };
    await answerApi(page, { look: "console", alert: longer });
    await page.goto(`/alerts/${longer.id}?from=${latency.from}&to=${latency.to}`);

    const chart = page.getByLabel("Request duration: use the arrow keys to read each moment");
    await chart.scrollIntoViewIfNeeded();
    const box = await chart.boundingBox();
    const band = await chart.locator(".ins-shade").boundingBox();

    expect(box).not.toBeNull();
    expect(band).not.toBeNull();
    expect(band?.x ?? 0).toBeGreaterThanOrEqual(box?.x ?? 0);
    expect((band?.x ?? 0) + (band?.width ?? 0)).toBeLessThanOrEqual((box?.x ?? 0) + (box?.width ?? 0));
    await page.screenshot({ path: testInfo.outputPath("alert-band.png") });
  });
});
