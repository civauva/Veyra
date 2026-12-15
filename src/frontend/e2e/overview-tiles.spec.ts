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
    await expect(page.getByRole("region", { name: "Services" })).toContainText("payments-gateway");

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
        await expect(page.getByRole("region", { name: "Services" })).toContainText("payments-gateway");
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

    await expect(page.getByRole("region", { name: "What needs you" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Customize" })).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Pipeline executions" })).toHaveCount(0);
    expect(new URL((await asked).url()).searchParams.get("tiles")).toBe("needsYou");
  });

  for (const scheme of ["light", "dark"] as const) {
    test(`lists what needs you on Simple, in ${scheme}, each row opening its thing in the range (ADR 0082)`, async ({
      page,
    }) => {
      await answerApi(page, { look: "console", view: "simple" });
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto("/?range=7d");

      const list = page.getByRole("region", { name: "What needs you" });
      await expect(list).toContainText("payments-gateway");
      for (const table of ["Services", "Infrastructure", "SQL Server databases"]) {
        await expect(page.getByRole("region", { name: table, exact: true })).toHaveCount(0);
      }
      await expect(list).toContainText("more are fine");
      const sideways = await page.evaluate(() =>
        [...document.querySelectorAll(".ov-scroll")].some((box) => box.scrollWidth > box.clientWidth + 1),
      );
      expect(sideways).toBe(false);

      await list.getByRole("link", { name: "payments-gateway" }).click();
      await expect(page).toHaveURL(/\/services\/payments-gateway\?environment=production&range=7d/);
    });
  }

  test("shows one column on a phone, in board order, without Customize", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "phone", "The phone's single column.");
    await answerApi(page, { look: "console" });
    await page.goto("/");
    await expect(page.getByRole("region", { name: "Services" })).toContainText("payments-gateway");

    await expect(page.getByRole("button", { name: "Customize" })).toBeHidden();
    const lefts = await page
      .locator(".ov-tile")
      .evaluateAll((tiles) => [...new Set(tiles.map((tile) => Math.round(tile.getBoundingClientRect().left)))]);
    expect(lefts).toHaveLength(1);
  });

  test("gives a tile its share of the page, and a phone's tiles their content's height (VEY-148)", async ({
    page,
  }, testInfo) => {
    test.setTimeout(120_000);
    await answerApi(page, { look: "console" });
    await page.goto("/");
    await expect(page.getByRole("region", { name: "Services" })).toContainText("payments-gateway");

    await saveBoard(page, [
      { tile: "figures", size: "full" },
      { tile: "needs", size: "tall", height: "page" },
      { tile: "activity", size: "wide", height: "half" },
      { tile: "applications", size: "wide", height: "half" },
      { tile: "infrastructure", size: "small", height: "quarter" },
      { tile: "topology", size: "wide", height: "twoThirds" },
    ]);
    await page.reload();
    await expect(page.getByRole("region", { name: "Services" })).toContainText("payments-gateway");

    const measured = await page.evaluate(() => {
      const screen = document.querySelector<HTMLElement>(".ov");
      const style = screen ? getComputedStyle(screen) : null;
      const visible =
        screen && style ? screen.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom) : 0;
      const height = (tile: string) =>
        document.querySelector<HTMLElement>(`.ov-tile[data-tile="${tile}"]`)?.getBoundingClientRect().height ?? 0;

      return {
        visible,
        needs: height("needs"),
        activity: height("activity"),
        applications: height("applications"),
        infrastructure: height("infrastructure"),
        topology: height("topology"),
      };
    });

    const share = (part: number) => Math.max(220, part * (measured.visible + 14) - 14);

    if (testInfo.project.name === "phone") {
      expect(measured.needs).toBeLessThan(measured.visible);
    } else {
      expect(measured.needs).toBeCloseTo(share(1), 0);
      expect(measured.activity).toBeCloseTo(share(1 / 2), 0);
      // Two halves stacked beside a whole page fill it, the gap between them included.
      expect(measured.activity + 14 + measured.applications).toBeCloseTo(measured.needs, 0);
      expect(measured.infrastructure).toBeCloseTo(share(1 / 4), 0);
      expect(Math.abs(measured.topology - share(2 / 3))).toBeLessThan(2);
    }

    expect(await spills(page)).toEqual({ page: false, tables: [], tiles: [] });

    // A list in a tile with a height shows the rows that fit it, none cut at its foot.
    await expect
      .poll(() =>
        page.evaluate(() =>
          [...document.querySelectorAll<HTMLElement>(".ov-tile[data-height] .ov-body")]
            .filter((body) => {
              const list = body.firstElementChild;

              return (
                list !== null &&
                Math.max(list.getBoundingClientRect().height, list.scrollHeight) > body.clientHeight + 1
              );
            })
            .map((body) => body.closest(".ov-tile")?.getAttribute("data-tile")),
        ),
      )
      .toEqual([]);
  });
});
