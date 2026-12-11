import { expect, test, type Page } from "@playwright/test";

import { answerApi } from "./api";

/*
 * The dependency map's layout (ADR 0074, ADR 0078): it is always laid out from telemetry, marks what is new, and fades
 * what went quiet. Fixed layouts belong to the topology maps people draw.
 */

/** Whether the page, or any screen's own scrolling area, is wider than the window. */
async function scrollsSideways(page: Page): Promise<boolean> {
  return page.evaluate(
    () =>
      document.documentElement.scrollWidth > window.innerWidth ||
      [...document.querySelectorAll("main")].some((main) => main.scrollWidth > main.clientWidth + 1),
  );
}

test.describe("Map layouts (ADR 0074)", () => {
  test("marks a new block and fades a quiet one on an open map, and says so above it", async ({ page }, testInfo) => {
    await answerApi(page, { look: "console", mapChanges: true });
    await page.goto("/?tab=topology");

    const map = page.getByRole("region", { name: "Topology map" });
    const note = map.getByRole("status").filter({ hasText: "In the last day" });
    await expect(note).toContainText("1 new");
    await expect(note).toContainText("1 quiet");
    await expect(map.getByRole("button", { name: /^inventory-api,/ })).toHaveClass(/\bnew\b/);
    await expect(map.getByRole("button", { name: /^legacy-api,/ })).toHaveClass(/\bquiet\b/);
    await expect(map.getByText("quiet 4 h")).toBeAttached();
    await expect(map.getByText("Laid out from telemetry")).toBeVisible();
    await expect(map.getByRole("button", { name: /^Layout/ })).toHaveCount(0);

    await note.getByRole("button", { name: "Show on the map" }).click();
    await expect(map.getByRole("button", { name: /^inventory-api,/ })).toHaveClass(/found/);

    await page.screenshot({ path: testInfo.outputPath("map-open.png"), animations: "disabled" });
    // The marks read in the dark theme too.
    await page.emulateMedia({ colorScheme: "dark" });
    await expect(map.getByRole("button", { name: /^legacy-api,/ })).toHaveClass(/\bquiet\b/);
    await page.screenshot({ path: testInfo.outputPath("map-open-dark.png"), animations: "disabled" });
    expect(await scrollsSideways(page)).toBe(false);
  });
});
