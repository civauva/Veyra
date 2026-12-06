import { expect, test, type Page } from "@playwright/test";

import { answerApi } from "./api";
import { onDesktop } from "./sizes";

/*
 * The data flow into Veyra (VEY-125 part 3): a tab of the Console Overview in the Advanced view, after the approved
 * mockup, at every size and without the page scrolling sideways. The mocked API answers the mockup's busy flow.
 */

/** Whether the page, or any screen's own scrolling area, is wider than the window. */
async function scrollsSideways(page: Page): Promise<boolean> {
  return page.evaluate(
    () =>
      document.documentElement.scrollWidth > window.innerWidth ||
      [...document.querySelectorAll("main")].some((main) => main.scrollWidth > main.clientWidth + 1),
  );
}

test.describe("Data flow (VEY-125 part 3)", () => {
  test("opens the flow from the Overview with its figures, queues, and links", async ({ page }, testInfo) => {
    await answerApi(page, { look: "console" });
    await page.goto("/");

    // The flow is a tile of the one Overview page (ADR 0046); Expand grows it over the board.
    await page.getByRole("button", { name: "Expand Data flow" }).click();
    await expect(page).toHaveURL(/expand=dataFlow/);

    const figures = page.getByRole("region", { name: "Flow figures" });
    await expect(figures).toContainText("4.70k");
    await expect(figures).toContainText("from 13 senders");
    await expect(figures).toContainText("traces queue is full");
    await expect(figures).toContainText("120");

    const traces = page.getByRole("meter", { name: "Traces queue full" });
    await expect(traces).toHaveAttribute("aria-valuenow", "91");
    await expect(page.locator(".df-queue.caution")).toContainText("120 dropped");
    await expect(page.getByRole("region", { name: "Senders" })).toContainText("503 · 42/min");
    await expect(page.getByRole("region", { name: "Storage" })).toContainText("41.2 GB");

    // A desktop draws the four columns side by side; tablets and phones stack them, senders first.
    const senders = await page.getByRole("link", { name: "OTel SDKs" }).boundingBox();
    const logs = await page.getByRole("link", { name: "Logs queue" }).boundingBox();

    if (onDesktop(testInfo)) {
      expect(logs?.x ?? 0).toBeGreaterThan((senders?.x ?? 0) + 150);
    } else {
      expect(logs?.y ?? 0).toBeGreaterThan(senders?.y ?? 0);
    }

    expect(await scrollsSideways(page)).toBe(false);

    await page.getByRole("region", { name: "Storage" }).getByRole("link", { name: "Logs" }).click();
    await expect(page).toHaveURL(/\/explore\/logs/);
  });

  test("pauses refreshing and explains a full queue inside the window", async ({ page }) => {
    await answerApi(page, { look: "console" });
    await page.goto("/?tab=flow");

    await page.getByRole("button", { name: "Pause" }).click();
    await expect(page.getByRole("button", { name: "Resume" })).toBeVisible();
    await expect(page.getByText("Paused · records per second, 10-second average")).toBeVisible();

    const help = page.getByRole("button", { name: "What Traces queue means" });
    await help.scrollIntoViewIfNeeded();
    await help.click();
    const tip = page.getByRole("tooltip");
    await expect(tip).toContainText("Settings → Ingestion");
    const box = await tip.boundingBox();
    expect(box?.x ?? -1).toBeGreaterThanOrEqual(0);
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(page.viewportSize()?.width ?? 0);
    expect(await scrollsSideways(page)).toBe(false);
  });

  test("keeps the Simple view without the tab", async ({ page }) => {
    await answerApi(page, { look: "console", view: "simple" });
    await page.goto("/?tab=flow");

    await expect(page.getByRole("region", { name: "Figures" })).toBeVisible();
    await expect(page.getByRole("tab", { name: "Data flow" })).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Data flow" })).toHaveCount(0);
  });
});
