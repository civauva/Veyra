import { expect, test, type Page } from "@playwright/test";

import { applyCatalog } from "../src/topology/topologyCatalog";
import { shopCatalog, shopSeen } from "../src/topology/testTopology";
import { answerApi } from "./api";

/** The Advanced Overview, with a map of only four blocks when `tiny`, as a small environment has. */
async function openOverview(page: Page, tiny = false) {
  await page.addInitScript(() => localStorage.setItem("veyra.view", "advanced"));
  await answerApi(page, { look: "console" });

  if (tiny) {
    const map = applyCatalog(shopSeen, shopCatalog);
    const keep = new Set(map.nodes.slice(0, 4).map((node) => node.id));

    await page.route("**/api/v1/topology?**", (route) =>
      route.fulfill({
        json: {
          ...map,
          nodes: map.nodes.filter((node) => keep.has(node.id)),
          edges: map.edges.filter((edge) => keep.has(edge.from) && keep.has(edge.to)),
        },
      }),
    );
  }
}

/** The zoom a set of buttons shows, as a number of percent. */
async function zoomOf(page: Page, scope: string) {
  const words = await page.locator(scope).getByRole("group", { name: "Zoom" }).locator(".zc-zoom").textContent();

  return Number.parseInt(words ?? "", 10);
}

/**
 * Expects the map tile's drawing to be fitted to the room the tile gives it: its width or the most height its canvas
 * may take, whichever runs out first, never above 100%, and not to a room the tile had before it settled.
 */
async function fitsItsRoom(page: Page) {
  const tile = page.locator('[data-tile="topology"]');
  const canvas = tile.getByRole("group", { name: "Dependency map canvas" });
  await expect(canvas.locator(".topo-card").first()).toBeVisible();

  const expected = () =>
    canvas.evaluate((view) => {
      const svg = view.querySelector("svg");
      const [, , width = 1, height = 1] = (svg?.getAttribute("viewBox") ?? "").split(" ").map(Number);
      const most = Number.parseFloat(getComputedStyle(view).maxHeight);
      const room = Number.isFinite(most) ? most : Infinity;

      return Math.round(100 * Math.min(1, view.clientWidth / width, room / height));
    });

  await expect.poll(async () => (await zoomOf(page, '[data-tile="topology"]')) - (await expected())).toBe(0);
}

test.describe("The map and the flow, fitted and zoomed (VEY-138)", () => {
  test("draws a small map at its own size in a tile no taller than it", async ({ page }, info) => {
    await openOverview(page, true);
    await page.goto("/");

    const tile = page.locator('[data-tile="topology"]');
    const canvas = tile.getByRole("group", { name: "Dependency map canvas" });
    await expect(canvas.locator(".topo-card").first()).toBeVisible();

    // On a phone even a small map is wider than the screen, so it is fitted below its own size.
    const zoom = await zoomOf(page, '[data-tile="topology"]');

    if (info.project.name === "phone") {
      expect(zoom).toBeLessThan(100);
    } else {
      expect(zoom).toBe(100);
    }

    await expect(tile.getByRole("button", { name: "Fit" })).toHaveAttribute("aria-pressed", "true");

    // The cards are drawn at their own size, not blown up to the tile's width.
    const card = await canvas.locator(".topo-card").first().boundingBox();
    expect(card?.width).toBeLessThan(140);

    // The canvas is no taller than the map, and no taller than a two-row tile allows.
    const box = await canvas.boundingBox();
    expect(box?.height).toBeLessThanOrEqual(620);
  });

  test("fits a larger map, zooms with the buttons, the wheel, and the keyboard, and moves by dragging", async ({
    page,
  }, info) => {
    await openOverview(page);
    await page.goto("/");

    const tile = page.locator('[data-tile="topology"]');
    const canvas = tile.getByRole("group", { name: "Dependency map canvas" });
    await expect(canvas.locator(".topo-card").first()).toBeVisible();
    await tile.scrollIntoViewIfNeeded();

    const fitted = await zoomOf(page, '[data-tile="topology"]');
    expect(fitted).toBeLessThanOrEqual(100);

    // Nothing spills: the fitted map is inside its canvas.
    expect(await canvas.evaluate((box) => box.scrollWidth <= box.clientWidth + 1)).toBe(true);

    await tile.getByRole("button", { name: "Zoom in" }).click();
    expect(await zoomOf(page, '[data-tile="topology"]')).toBeGreaterThan(fitted);
    await expect(tile.getByRole("button", { name: "Fit" })).toHaveAttribute("aria-pressed", "false");

    await tile.getByRole("button", { name: "Actual size" }).click();
    expect(await zoomOf(page, '[data-tile="topology"]')).toBe(100);

    await tile.getByRole("button", { name: "Fit" }).click();
    expect(await zoomOf(page, '[data-tile="topology"]')).toBe(fitted);

    // The keyboard, from the canvas.
    await canvas.focus();
    await page.keyboard.press("+");
    expect(await zoomOf(page, '[data-tile="topology"]')).toBeGreaterThan(fitted);
    await page.keyboard.press("f");
    expect(await zoomOf(page, '[data-tile="topology"]')).toBe(fitted);

    if (info.project.name === "phone") {
      return;
    }

    // Ctrl and the wheel zoom around the pointer, as a touchpad's pinch does.
    const box = await canvas.boundingBox();
    await page.mouse.move((box?.x ?? 0) + 100, (box?.y ?? 0) + 100);
    await page.keyboard.down("Control");
    await page.mouse.wheel(0, -300);
    await page.keyboard.up("Control");
    await expect.poll(() => zoomOf(page, '[data-tile="topology"]')).toBeGreaterThan(fitted);

    // Dragging moves the map, and stays on the Overview: a drag is not a click on the tile.
    await tile.getByRole("button", { name: "Actual size" }).click();
    await tile.getByRole("button", { name: "Zoom in" }).click();
    await tile.getByRole("button", { name: "Zoom in" }).click();

    if (info.project.name === "wide") {
      // A wide window shows this map whole even at the largest zoom, so there is nothing to drag.
      return;
    }

    expect(await canvas.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);
    const before = await canvas.evaluate((element) => element.scrollLeft);
    await page.mouse.move((box?.x ?? 0) + 300, (box?.y ?? 0) + 150);
    await page.mouse.down();
    await page.mouse.move((box?.x ?? 0) + 120, (box?.y ?? 0) + 150, { steps: 6 });
    await page.mouse.up();

    expect(await canvas.evaluate((element) => element.scrollLeft)).toBeGreaterThan(before);
    await expect(page).not.toHaveURL(/expand=/);
  });

  test("zooms out from Fit, even a large map fitted below a quarter (VEY-140)", async ({ page }, info) => {
    await page.addInitScript(() => localStorage.setItem("veyra.view", "advanced"));
    await answerApi(page, { look: "console" });

    const map = applyCatalog(shopSeen, shopCatalog);
    const first = map.nodes[0] as (typeof map.nodes)[number];
    const many = Array.from({ length: 60 }, (_, i) => ({
      ...first,
      id: `service:production:extra-${i}`,
      name: `extra-${i}`,
      column: "services" as const,
      system: null,
      row: 100 + i,
    }));

    await page.route("**/api/v1/topology?**", (route) =>
      route.fulfill({ json: { ...map, nodes: [...map.nodes, ...many] } }),
    );

    for (const [path, scope] of [
      ["/", '[data-tile="topology"]'],
      ["/?expand=topology", ".topo-foot"],
      ["/", '[data-tile="dataFlow"]'],
    ] as const) {
      // On a phone the flow stacks unscaled, without zoom.
      if (info.project.name === "phone" && scope.includes("dataFlow")) {
        continue;
      }

      await page.goto(path);
      const tools = page.locator(scope).getByRole("group", { name: "Zoom" });
      await expect(tools).toBeVisible();
      await expect(page.locator(".zc-view").first()).toBeVisible();

      const fitted = await zoomOf(page, scope);
      const out = tools.getByRole("button", { name: "Zoom out" });

      await expect(out).toBeEnabled();
      await out.click();
      expect(await zoomOf(page, scope)).toBeLessThan(fitted);
    }
  });

  test("fits the map to the whole room of a tile with a height, as the tile settles (VEY-169)", async ({
    page,
  }, info) => {
    test.skip(info.project.name === "phone", "A phone's tiles take their content's height (ADR 0050).");
    await page.addInitScript(() => localStorage.setItem("veyra.view", "advanced"));
    await answerApi(page, { look: "console" });

    const map = applyCatalog(shopSeen, shopCatalog);
    const first = map.nodes[0] as (typeof map.nodes)[number];
    const many = Array.from({ length: 30 }, (_, i) => ({
      ...first,
      id: `service:production:extra-${i}`,
      name: `extra-${i}`,
      column: "services" as const,
      system: null,
      row: 100 + i,
    }));

    await page.route("**/api/v1/topology?**", (route) =>
      route.fulfill({ json: { ...map, nodes: [...map.nodes, ...many] } }),
    );
    await page.goto("/");

    for (const [size, height] of [
      ["full", "page"],
      ["fullTall", null],
      ["wide", "twoThirds"],
      ["large", "half"],
      ["full", "page"],
    ] as const) {
      await page.evaluate(
        async (tiles) => {
          await fetch("/api/v1/overview/layout", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ tiles }),
          });
        },
        [
          { tile: "figures", size: "full" },
          { tile: "topology", size, height },
          { tile: "needs", size: "small" },
        ],
      );
      await page.reload();
      await fitsItsRoom(page);
    }

    // The page grows once a notice above it goes, and the tile with it: the map is fitted to the larger room.
    for (const page_ of ["420px", "980px"]) {
      await page.locator(".ov-board").evaluate((board, height) => board.style.setProperty("--ov-page", height), page_);
      await fitsItsRoom(page);
    }
  });

  test("keeps the zoom under the expanded map, covering none of it", async ({ page }) => {
    await openOverview(page);
    await page.goto("/?expand=topology");

    const canvas = page.getByRole("group", { name: "Dependency map canvas" });
    await expect(canvas.locator(".topo-card").first()).toBeVisible();

    const tools = page.locator(".topo-foot").getByRole("group", { name: "Zoom" });
    await expect(tools).toBeVisible();

    const map = await canvas.boundingBox();
    const buttons = await tools.boundingBox();
    expect((buttons?.y ?? 0) >= (map?.y ?? 0) + (map?.height ?? 0) - 1).toBe(true);
  });

  test("fits the flow in its tile and zooms it, and stacks it unscaled on a phone", async ({ page }, info) => {
    await openOverview(page);
    await page.goto("/");

    const tile = page.locator('[data-tile="dataFlow"]');
    await expect(tile.getByRole("region", { name: "How telemetry flows" })).toBeVisible();

    if (info.project.name === "phone") {
      await expect(tile.getByRole("group", { name: "Zoom" })).toHaveCount(0);

      return;
    }

    const fitted = await zoomOf(page, '[data-tile="dataFlow"]');
    expect(fitted).toBeLessThanOrEqual(100);

    const canvas = tile.getByRole("group", { name: "Data flow canvas" });
    expect(await canvas.evaluate((box) => box.scrollWidth <= box.clientWidth + 1)).toBe(true);

    await tile.getByRole("button", { name: "Zoom in" }).click();
    expect(await zoomOf(page, '[data-tile="dataFlow"]')).toBeGreaterThan(fitted);
  });

  test("shows the zoom in the expanded flow's tools, in both themes", async ({ page }, info) => {
    await openOverview(page);

    for (const scheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto("/?expand=dataFlow");
      await expect(page.getByRole("region", { name: "Data flow" })).toBeVisible();

      const tools = page.locator(".df-tools").getByRole("group", { name: "Zoom" });
      await expect(tools).toHaveCount(info.project.name === "phone" ? 0 : 1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    }
  });
});
