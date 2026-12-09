import { expect, test, type Page } from "@playwright/test";

import { answerApi } from "./api";

/*
 * The map's layouts (ADR 0074): an open map marks what is new and fades what went quiet; a fixed one keeps its drawing
 * and lists what arrived since; one that allows new blocks gives them a free place, marked New, to keep or hide.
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
    await expect(map.getByRole("button", { name: /Layout\s*Open/ })).toBeVisible();

    await note.getByRole("button", { name: "Show on the map" }).click();
    await expect(map.getByRole("button", { name: /^inventory-api,/ })).toHaveClass(/found/);

    await page.screenshot({ path: testInfo.outputPath("map-open.png"), animations: "disabled" });
    // The marks read in the dark theme too.
    await page.emulateMedia({ colorScheme: "dark" });
    await expect(map.getByRole("button", { name: /^legacy-api,/ })).toHaveClass(/\bquiet\b/);
    await page.screenshot({ path: testInfo.outputPath("map-open-dark.png"), animations: "disabled" });
    expect(await scrollsSideways(page)).toBe(false);
  });

  test("fixes the map for everyone, lists a block that arrives later, and adds it", async ({ page }, testInfo) => {
    await answerApi(page, { look: "console", mapChanges: true });
    await page.goto("/?tab=topology");

    const map = page.getByRole("region", { name: "Topology map" });
    await map.getByRole("button", { name: /Layout\s*Open/ }).click();
    const menu = page.getByRole("menu", { name: "How the map is laid out" });
    await expect(menu.getByRole("menuitemradio", { name: /^Open/ })).toHaveAttribute("aria-checked", "true");
    // The focus starts on the layout in use, and the arrows move between layouts.
    await expect(menu.getByRole("menuitemradio", { name: /^Open/ })).toBeFocused();
    await page.keyboard.press("Home");
    await expect(menu.getByRole("menuitemradio", { name: /^Fixed The map stays/ })).toBeFocused();
    await page.keyboard.press("ArrowUp");
    await expect(menu.getByRole("menuitemradio", { name: /^Open/ })).toBeFocused();
    await page.screenshot({ path: testInfo.outputPath("map-layout-menu.png"), animations: "disabled" });
    await menu.getByRole("menuitemradio", { name: /^Fixed The map stays/ }).click();

    const note = map.getByRole("status").filter({ hasText: "Telemetry does not change this map." });
    await expect(note).toContainText("1 block seen that are not on it");
    await expect(map.getByRole("button", { name: /^search-api,/ })).toHaveCount(0);
    await expect(map.getByRole("button", { name: /^inventory-api,/ })).toBeVisible();

    await note.getByRole("button", { name: "Review" }).click();
    await expect(note.getByRole("list", { name: "Blocks not on the map" })).toContainText("search-api");
    await page.screenshot({ path: testInfo.outputPath("map-fixed.png"), animations: "disabled" });
    await note.getByRole("button", { name: "Add to the map" }).click();

    await expect(map.getByRole("button", { name: /^search-api,/ })).toBeVisible();
    await expect(note).not.toContainText("not on it");
    expect(await scrollsSideways(page)).toBe(false);
  });

  test("gives a block that arrives on a fixed map that allows new ones a place, to keep", async ({
    page,
  }, testInfo) => {
    await answerApi(page, { look: "console", mapChanges: true });
    await page.goto("/?tab=topology");

    const map = page.getByRole("region", { name: "Topology map" });
    await map.getByRole("button", { name: /Layout\s*Open/ }).click();
    await page.getByRole("menuitemradio", { name: /^Fixed, new allowed/ }).click();

    const fresh = map.getByRole("button", { name: /^search-api,/ });
    await expect(fresh).toHaveClass(/\bnew\b/);
    await expect(map.getByRole("status").filter({ hasText: "Fixed, new allowed" })).toContainText("1 new");

    await fresh.click();
    const side = page.getByRole("complementary", { name: "Selected block" });
    await expect(side.getByText("New on the map.")).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath("map-fixed-new.png"), animations: "disabled" });
    await side.getByRole("button", { name: "Keep it here" }).click();

    await expect(fresh).not.toHaveClass(/\bnew\b/);
    await expect(side.getByText("New on the map.")).toHaveCount(0);
    expect(await scrollsSideways(page)).toBe(false);
  });
});
