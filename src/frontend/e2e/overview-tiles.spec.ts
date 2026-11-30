import { expect, test, type Page } from "@playwright/test";

import type { OverviewTile, OverviewTileSize } from "../src/api/types";
import { overviewCatalog } from "../src/overview/testOverview";
import { answerApi } from "./api";

/** Saves a board as the person's own through the page, as Customize does, so the next load shows it. */
async function saveBoard(page: Page, tiles: OverviewTile[]) {
  await page.evaluate(async (body) => {
    await fetch("/api/v1/overview/layout", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tiles: body }),
    });
  }, tiles);
}

/** What spills: the page scrolling sideways, a table cut at its tile's edge, or a tile's content wider than it. */
async function spills(page: Page) {
  return page.evaluate(() => ({
    page: document.documentElement.scrollWidth > window.innerWidth,
    tables: [...document.querySelectorAll(".ov-tile .ov-scroll")]
      .filter((box) => box.scrollWidth > box.clientWidth + 1)
      .map((box) => box.closest(".ov-tile")?.getAttribute("data-tile")),
    tiles: [...document.querySelectorAll<HTMLElement>(".ov-tile")]
      .filter((tile) => tile.scrollWidth > tile.clientWidth + 1)
      .map((tile) => tile.getAttribute("data-tile")),
  }));
}

test.describe("Overview tiles (ADR 0046)", () => {
  test("shows every tile at every size it offers without spilling, in both themes", async ({ page }) => {
    test.setTimeout(120_000);
    await answerApi(page, { look: "console" });
    await page.goto("/");
    await expect(page.getByRole("region", { name: "Applications" })).toContainText("payments-gateway");

    const sizes: OverviewTileSize[] = ["small", "medium", "wide", "full", "tall", "large"];

    for (const scheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: scheme });

      for (const size of sizes) {
        // Every tile at this size where it is made for it; the others at their first size.
        const tiles = overviewCatalog.map((kind) => ({
          tile: kind.id,
          size: kind.sizes.includes(size) ? size : (kind.sizes[0] ?? "small"),
        }));
        await saveBoard(page, tiles);
        await page.reload();
        await expect(page.getByRole("region", { name: "Applications" })).toContainText("payments-gateway");
        await expect(page.getByRole("region", { name: "SQL Server databases" })).toContainText("Backup late");

        expect(await spills(page), `${size} tiles, ${scheme} theme`).toEqual({ page: false, tables: [], tiles: [] });
        await expect(page.locator(".ov-tile")).toHaveCount(overviewCatalog.length);
      }
    }
  });

  test("arranges the board with Customize and keeps it after a reload", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === "phone", "A phone shows the board but does not arrange it.");
    await answerApi(page, { look: "console" });
    await page.goto("/");
    await expect(page.getByRole("region", { name: "Collector health" })).toBeVisible();

    await page.getByRole("button", { name: "Customize" }).click();
    const bar = page.getByRole("toolbar", { name: "Customize the Overview" });
    await expect(bar).toContainText("12 of 16 tiles");
    await page.getByRole("combobox", { name: "Size of Request activity" }).selectOption("wide");
    await page.getByRole("button", { name: "Remove Collector health" }).click();
    await page.getByRole("button", { name: "Move Telemetry ingestion earlier" }).click();
    await expect(bar).toContainText("11 of 16 tiles");
    await expect(page.getByRole("region", { name: "Add a tile" })).toContainText("Collector health");
    await page.getByRole("button", { name: "Save", exact: true }).click();

    await expect(bar).toBeHidden();
    await page.reload();
    await expect(page.getByRole("region", { name: "Request activity" })).toBeVisible();
    await expect(page.locator('[data-tile="activity"]')).toHaveAttribute("data-size", "wide");
    await expect(page.getByRole("region", { name: "Collector health" })).toHaveCount(0);
    const order = await page
      .locator(".ov-tile")
      .evaluateAll((tiles) => tiles.map((tile) => tile.getAttribute("data-tile")));
    expect(order.slice(0, 4)).toEqual(["figures", "needs", "ingestion", "activity"]);
  });

  test("arranges the board with the keyboard alone", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === "phone", "A phone shows the board but does not arrange it.");
    await answerApi(page, { look: "console" });
    await page.goto("/");
    await expect(page.getByRole("region", { name: "Needs attention" })).toBeVisible();

    await page.getByRole("button", { name: "Customize" }).focus();
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: "Move Needs attention later" }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("group", { name: "Needs attention, tile 3 of 12" })).toBeVisible();
    await page.getByRole("button", { name: "Save", exact: true }).focus();
    await page.keyboard.press("Enter");

    await expect(page.getByRole("toolbar", { name: "Customize the Overview" })).toBeHidden();
    const order = await page
      .locator(".ov-tile")
      .evaluateAll((tiles) => tiles.map((tile) => tile.getAttribute("data-tile")));
    expect(order.slice(0, 3)).toEqual(["figures", "activity", "needs"]);
  });

  test("lets an Admin save the board for everyone", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === "phone", "A phone shows the board but does not arrange it.");
    const saved: unknown[] = [];
    page.on("request", (request) => {
      if (request.url().endsWith("/api/v1/overview/layout/default") && request.method() === "PUT") {
        saved.push(request.postDataJSON());
      }
    });
    await answerApi(page, { look: "console" });
    await page.goto("/");
    await expect(page.getByRole("region", { name: "Collector health" })).toBeVisible();

    await page.getByRole("button", { name: "Customize" }).click();
    await page.getByRole("button", { name: "Remove Collector health" }).click();
    await page.getByRole("button", { name: "Save for everyone" }).click();

    await expect(page.getByRole("toolbar", { name: "Customize the Overview" })).toBeHidden();
    expect(saved).toHaveLength(1);
    await expect(page.getByRole("region", { name: "Collector health" })).toHaveCount(0);
  });

  test("keeps Simple to Veyra's own short board, without Customize", async ({ page }) => {
    await answerApi(page, { look: "console", view: "simple" });
    const asked = page.waitForRequest((request) => request.url().includes("/api/v1/overview?"));
    await page.goto("/");

    await expect(page.getByRole("region", { name: "Applications" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Customize" })).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Pipeline executions" })).toHaveCount(0);
    expect(new URL((await asked).url()).searchParams.get("tiles")).toBe(
      "figures,needs,activity,applications,infrastructure,databases",
    );
  });

  test("shows one column on a phone, in board order, without Customize", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "phone", "The phone's single column.");
    await answerApi(page, { look: "console" });
    await page.goto("/");
    await expect(page.getByRole("region", { name: "Applications" })).toContainText("payments-gateway");

    await expect(page.getByRole("button", { name: "Customize" })).toBeHidden();
    const lefts = await page
      .locator(".ov-tile")
      .evaluateAll((tiles) => [...new Set(tiles.map((tile) => Math.round(tile.getBoundingClientRect().left)))]);
    expect(lefts).toHaveLength(1);
  });
});
