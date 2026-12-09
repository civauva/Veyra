import { expect, test, type Page } from "@playwright/test";

import { answerApi } from "./api";
import { onDesktop } from "./sizes";

/*
 * The topology map (VEY-125, ADR 0043): a tab of the Console Overview in the Advanced view, one line in Simple, and a
 * service's Dependencies panel, at every size and without the page scrolling sideways. Forecast's home is fitted to one
 * screen and keeps no tab; its screens reach the map through a service's Dependencies.
 */

/** Whether the page, or any screen's own scrolling area, is wider than the window. */
async function scrollsSideways(page: Page): Promise<boolean> {
  return page.evaluate(
    () =>
      document.documentElement.scrollWidth > window.innerWidth ||
      [...document.querySelectorAll("main")].some((main) => main.scrollWidth > main.clientWidth + 1),
  );
}

test.describe("Topology (VEY-125)", () => {
  test("opens the map from the Overview and shows what breaks if orders-api fails", async ({ page }, testInfo) => {
    await answerApi(page, { look: "console" });
    await page.goto("/");

    // The map is a tile of the one Overview page (ADR 0046); Expand grows it over the board.
    await page.getByRole("button", { name: "Expand Dependency map" }).click();
    await expect(page).toHaveURL(/expand=topology/);
    const map = page.getByRole("region", { name: "Topology map" });
    await expect(map.locator(`[data-frame="group:sys-1"]`)).toContainText("Shop");
    await expect(map.getByText("140/s · 6.2% err")).toBeAttached();

    await map.getByRole("button", { name: /^orders-api,/ }).click();

    const side = page.getByRole("complementary", { name: "Selected block" });
    await expect(side.getByRole("heading", { name: "orders-api" })).toBeVisible();
    await expect(side.getByRole("link", { name: /1 critical open on orders-api/ })).toBeVisible();
    await expect(side.getByRole("link", { name: "Open orders-api" })).toBeVisible();
    await expect(page.getByText("Blast radius of orders-api: 2 callers · 4 possible causes")).toBeVisible();
    await expect(map.getByRole("button", { name: /^shop-web,/ })).toHaveClass(/blast/);
    await expect(map.getByRole("button", { name: /^orders-db,/ })).toHaveClass(/cause/);

    // The panel sits beside the map on a desktop, and under it on tablets and phones.
    const canvas = await page.locator(".topo-canvas").boundingBox();
    const panel = await side.boundingBox();

    if (onDesktop(testInfo)) {
      expect(panel?.x ?? 0).toBeGreaterThan((canvas?.x ?? 0) + (canvas?.width ?? 0) - 1);
    } else {
      expect(panel?.y ?? 0).toBeGreaterThan((canvas?.y ?? 0) + (canvas?.height ?? 0) - 1);
    }

    expect(await scrollsSideways(page)).toBe(false);
  });

  test("offers to watch a selected block: follow it, check it, alert on its logs (ADR 0068)", async ({
    page,
  }, testInfo) => {
    await answerApi(page, { look: "console" });
    await page.goto("/?tab=topology&range=1h");

    await page
      .getByRole("region", { name: "Topology map" })
      .getByRole("button", { name: /^orders-api,/ })
      .click();
    const watch = page.getByRole("complementary", { name: "Selected block" }).getByRole("region", { name: "Watch it" });
    await expect(watch.getByRole("button", { name: "Follow", exact: true })).toBeVisible();
    await expect(watch.getByRole("link", { name: "Alert on its logs" })).toBeVisible();
    await watch.scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath("topology-watch.png"), animations: "disabled" });
    expect(await scrollsSideways(page)).toBe(false);

    // The check form opens already watching it, in the same range.
    await watch.getByRole("link", { name: "Add uptime check" }).click();
    await expect(page).toHaveURL(/\/checks\?add=service%3Aorders-api&range=1h/);
    await expect(page.getByRole("dialog", { name: "Add a check" })).toBeVisible();
  });

  test("selects a group from its frame: its blocks, what breaks, and its host (VEY-211)", async ({
    page,
  }, testInfo) => {
    await answerApi(page, { look: "console" });
    await page.goto("/?tab=topology&range=1h");

    const map = page.getByRole("region", { name: "Topology map" });
    await map.getByRole("button", { name: "host", exact: true }).click();
    const heading = map.getByRole("button", { name: "app-01, host" });
    await heading.focus();
    await page.keyboard.press("Enter");

    await expect(heading).toHaveAttribute("aria-pressed", "true");
    const side = page.getByRole("complementary", { name: "Selected group" });
    await expect(side.getByRole("heading", { name: "app-01" })).toBeVisible();
    await expect(side.getByRole("region", { name: "Blocks" })).toContainText("orders-api");
    await expect(page.getByText(/^Blast radius of app-01:/)).toBeVisible();
    await side.scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath("topology-group.png"), animations: "disabled" });
    expect(await scrollsSideways(page)).toBe(false);

    // A block of the group selects that block.
    await side
      .getByRole("region", { name: "Blocks" })
      .getByRole("button", { name: /orders-api/ })
      .click();
    await expect(page.getByRole("complementary", { name: "Selected block" })).toContainText("orders-api");
  });

  test("selects a block from the keyboard and finds blocks without hiding any", async ({ page }) => {
    await answerApi(page, { look: "console" });
    await page.goto("/?tab=topology");

    const map = page.getByRole("region", { name: "Topology map" });
    const payments = map.getByRole("button", { name: /^payments-api,/ });
    await payments.focus();
    await page.keyboard.press("Enter");
    await expect(payments).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("complementary", { name: "Selected block" })).toContainText("payments-api");

    const blocks = await map.locator("[data-node]").count();
    await map.getByRole("searchbox", { name: "Find a block" }).fill("orders");
    await expect(map.getByText("2 found")).toBeVisible();
    await expect(map.getByRole("button", { name: /^orders-db,/ })).toHaveClass(/found/);
    expect(await map.locator("[data-node]").count()).toBe(blocks);
  });

  test("explains the map's tiles inside the window", async ({ page }) => {
    await answerApi(page, { look: "console" });
    await page.goto("/?tab=topology");
    await page
      .getByRole("region", { name: "Topology map" })
      .getByRole("button", { name: /^orders-api,/ })
      .click();

    const buttons = page.getByRole("region", { name: "Topology map" }).getByRole("button", { name: /^What .* means$/ });
    await expect(buttons.first()).toBeVisible();

    for (const button of await buttons.all()) {
      await button.scrollIntoViewIfNeeded();
      await button.click();
      const tip = page.getByRole("tooltip");
      await expect(tip).toBeVisible();
      const box = await tip.boundingBox();
      expect(box?.x ?? -1).toBeGreaterThanOrEqual(0);
      expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(page.viewportSize()?.width ?? 0);
      await page.keyboard.press("Escape");
    }

    expect(await scrollsSideways(page)).toBe(false);
  });

  test("leaves the topology out of the Simple view, and shows it once the view is Advanced (VEY-147)", async ({
    page,
  }) => {
    await answerApi(page, { look: "console", view: "simple" });
    await page.goto("/");

    await expect(page.getByRole("region", { name: "Figures" })).toBeVisible();
    await expect(page.getByRole("region", { name: "Topology" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Open the map/ })).toHaveCount(0);
    expect(await scrollsSideways(page)).toBe(false);

    await page.getByRole("button", { name: "Simple view" }).click();
    await page.getByRole("menuitemradio", { name: /Advanced/ }).click();

    await expect(page.getByRole("region", { name: "Dependency map" })).toBeVisible();

    await page.reload();

    await expect(page.getByRole("region", { name: "Dependency map" })).toBeVisible();
  });

  test("shows a service's dependencies, as a graph or on a phone as a list", async ({ page }, testInfo) => {
    await answerApi(page, { look: "console" });
    // Dependencies are an Advanced area of the page (ADR 0058).
    await page.goto("/services/orders-api/dependencies?environment=production");

    const panel = page.getByRole("region", { name: "Dependencies" });
    await panel.scrollIntoViewIfNeeded();
    await expect(panel).toBeVisible();

    if (testInfo.project.name === "phone") {
      await expect(panel.getByRole("group", { name: "Dependencies of orders-api" })).toBeHidden();
      await expect(panel.getByRole("region", { name: "Calls it" })).toContainText("api-gateway");
      await expect(panel.getByRole("region", { name: "It calls" })).toContainText("orders-db");
    } else {
      const graph = panel.getByRole("group", { name: "Dependencies of orders-api" });
      await expect(graph).toBeVisible();
      await expect(graph.getByRole("button", { name: /^shop-web,/ })).toHaveClass(/blast/);
      await expect(panel.getByRole("region", { name: "Calls it" })).toBeHidden();
    }

    const breaks = page.getByRole("region", { name: "What breaks if orders-api fails" });
    await expect(breaks).toContainText("calls it directly");
    expect(await scrollsSideways(page)).toBe(false);

    await breaks.getByRole("link", { name: "shop-web" }).click();
    await expect(page).toHaveURL(/\/services\/shop-web/);
  });

  test("opens a block or a line of the dependencies under the graph, and drills into a failed call (VEY-214)", async ({
    page,
  }, testInfo) => {
    await answerApi(page, { look: "console" });
    const line = "service:production:orders-api->database:production:orders-db";

    if (testInfo.project.name === "phone") {
      // A phone has the list, not the graph; a line opened by its address still shows.
      await page.goto(`/services/orders-api/dependencies?environment=production&depFlow=${encodeURIComponent(line)}`);
    } else {
      await page.goto("/services/orders-api/dependencies?environment=production");
      const graph = page.getByRole("group", { name: "Dependencies of orders-api" });
      await graph.getByRole("button", { name: /^payments-api,/ }).click();
      const block = page.getByRole("region", { name: /payments-api/ }).and(page.locator(".topo-details"));
      await expect(block).toBeVisible();
      await expect(page).toHaveURL(/dep=service/);

      await graph.getByRole("button", { name: /^orders-api calls orders-db/ }).click();
    }

    const flow = page.getByRole("region", { name: "Selected flow" });
    await flow.scrollIntoViewIfNeeded();
    await expect(flow).toContainText("Execution Timeout Expired");
    expect(await scrollsSideways(page)).toBe(false);

    await flow.getByRole("link", { name: /POST \/orders/ }).click();
    await expect(page).toHaveURL(/\/traces\/4bf92f3577b34da6a3ce929d0e0e4736/);
    await page.goBack();
    await expect(page.getByRole("region", { name: "Selected flow" })).toBeVisible();
  });

  test("shows what runs on a host, who calls it, and what breaks if the host fails", async ({ page }, testInfo) => {
    await answerApi(page, { look: "console" });
    await page.goto("/hosts/app-01/dependencies?range=1h");

    const panel = page.getByRole("region", { name: "Dependencies" });
    await panel.scrollIntoViewIfNeeded();
    await expect(panel).toBeVisible();

    if (testInfo.project.name === "phone") {
      await expect(panel.getByRole("region", { name: "Runs here" })).toContainText("orders-api");
      await expect(panel.getByRole("region", { name: "Calls them" })).toContainText("api-gateway");
    } else {
      const graph = panel.getByRole("group", { name: "Dependencies of app-01" });
      await expect(graph).toBeVisible();
      await expect(graph.getByText("RUNS HERE · 2")).toBeVisible();
      await expect(graph.getByRole("button", { name: /^shop-web,/ })).toHaveClass(/blast/);
    }

    const breaks = page.getByRole("region", { name: "What breaks if app-01 fails" });
    await expect(breaks).toContainText("calls orders-api, storefront-api");
    expect(await scrollsSideways(page)).toBe(false);
    await page.screenshot({ path: testInfo.outputPath("host-dependencies.png"), fullPage: true });

    await page.emulateMedia({ colorScheme: "dark" });
    await panel.scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath("host-dependencies-dark.png") });

    // A caller opens its own screen in the same range.
    await breaks.getByRole("link", { name: "api-gateway" }).click();
    await expect(page).toHaveURL(/\/services\/api-gateway\?.*range=1h/);
  });

  test("shows a database server's dependencies on its Overview, and says so when nothing calls it", async ({
    page,
  }) => {
    await answerApi(page, { look: "console" });
    await page.goto("/databases/microsoft.sql_server/sql-prod-01");

    const panel = page.getByRole("region", { name: "Dependencies" });
    await panel.scrollIntoViewIfNeeded();
    await expect(panel).toContainText("No calls to or from sql-prod-01 were seen in this range.");
    expect(await scrollsSideways(page)).toBe(false);
  });

  test("edits the map: connects two blocks with the dialog and saves it for everyone", async ({ page }, testInfo) => {
    await answerApi(page, { look: "console" });
    await page.goto("/?tab=topology");

    const map = page.getByRole("region", { name: "Topology map" });
    await expect(map.getByRole("button", { name: /^orders-api,/ })).toBeVisible();
    // What was set by hand shows in view mode too: the declared queue and its dashed edge, and the systems.
    await expect(map.getByText("writes · declared")).toBeAttached();
    await expect(map.getByRole("button", { name: /^order-events,/ })).toHaveClass(/declared/);
    await expect(map.locator('[data-frame="group:sys-1"]')).toContainText("Shop");

    if (testInfo.project.name === "phone") {
      // A phone keeps the map read only and says why, instead of an editor that does not fit.
      await expect(map.getByText("Editing needs a wider screen")).toBeVisible();
      await expect(map.getByRole("button", { name: "Edit topology" })).toHaveCount(0);
      expect(await scrollsSideways(page)).toBe(false);

      return;
    }

    await map.getByRole("button", { name: "Edit topology" }).click();
    await expect(page.getByText("Only Admins can edit · Save applies it for everyone")).toBeVisible();
    const bar = map.getByRole("toolbar", { name: "Edit the topology" });
    await bar.getByRole("button", { name: "Connect" }).click();
    await map.getByRole("button", { name: /^payments-api,/ }).click();
    await map.getByRole("button", { name: /^catalog-db,/ }).click();

    const dialog = page.getByRole("dialog", { name: "New dependency" });
    await expect(dialog.getByRole("combobox")).toHaveValue("catalog-db");
    await dialog.getByRole("button", { name: "reads" }).click();
    await dialog.getByPlaceholder("Why it is there, such as a fallback").fill("Prices for refunds");
    expect(await scrollsSideways(page)).toBe(false);
    await dialog.getByRole("button", { name: "Add dependency" }).click();

    await expect(bar.getByText("1 change")).toBeVisible();
    await bar.getByRole("button", { name: "Save" }).click();

    // Saved: edit mode ends, and the map read again draws the new dependency dashed.
    await expect(bar).toBeHidden();
    await expect(map.getByText("reads · declared")).toBeAttached();
    await expect(map.locator('.topo-edge.declared[data-edge$="#reads"]')).toHaveCount(1);
    expect(await scrollsSideways(page)).toBe(false);
  });

  test("joins a block to the one it really is, and draws it again (ADR 0055)", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === "phone", "The map is edited on larger screens.");
    await answerApi(page, { look: "console" });
    await page.goto("/?tab=topology");

    const map = page.getByRole("region", { name: "Topology map" });
    await map.getByRole("button", { name: "Edit topology" }).click();
    await map.getByRole("button", { name: /^catalog-db,/ }).click();
    await page.getByRole("combobox", { name: "Same as" }).selectOption({ label: "orders-db · production" });

    // At once, as Hide is: catalog-db goes, and orders-db stands for it, with Draw it again.
    await expect(map.getByRole("button", { name: /^catalog-db,/ })).toHaveCount(0);
    const standsFor = page.getByRole("list").filter({ hasText: "catalog-db" });
    await expect(standsFor.getByRole("button", { name: "Draw it again" })).toBeVisible();
    expect(await scrollsSideways(page)).toBe(false);

    await standsFor.getByRole("button", { name: "Draw it again" }).click();
    await expect(map.getByRole("button", { name: /^catalog-db,/ })).toBeVisible();
  });

  test("goes back to the Overview from the expanded map's trail, keeping the time range (VEY-169)", async ({
    page,
  }) => {
    await answerApi(page, { look: "console" });
    await page.goto("/?range=1h&expand=topology");

    const trail = page.getByRole("navigation", { name: "Where you are" });
    await expect(trail.getByText("Dependency map")).toBeVisible();
    await trail.getByRole("link", { name: "Overview" }).click();

    await expect.poll(() => new URL(page.url()).search).toBe("?range=1h");
    expect(new URL(page.url()).pathname).toBe("/");
    await expect(page.getByRole("button", { name: "Expand Dependency map" })).toBeVisible();
  });

  test("moves several blocks at once, resizes a card, arranges the map, and saves it (VEY-169)", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name === "phone", "The map is edited on larger screens.");
    await answerApi(page, { look: "console" });
    await page.goto("/?tab=topology");

    const map = page.getByRole("region", { name: "Topology map" });
    await map.getByRole("button", { name: "Edit topology" }).click();
    const bar = map.getByRole("toolbar", { name: "Edit the topology" });
    const orders = map.getByRole("button", { name: /^orders-api,/ });
    const payments = map.getByRole("button", { name: /^payments-api,/ });
    const box = async (block: typeof orders) => (await block.boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 };

    // Shift adds payments-api to the selection; dragging orders-api carries both by the same distance.
    await orders.click();
    await payments.click({ modifiers: ["Shift"] });
    const [ordersBefore, paymentsBefore] = [await box(orders), await box(payments)];
    await page.mouse.move(ordersBefore.x + 40, ordersBefore.y + 30);
    await page.mouse.down();
    await page.mouse.move(ordersBefore.x + 100, ordersBefore.y + 70, { steps: 8 });
    await page.mouse.up();
    const [ordersAfter, paymentsAfter] = [await box(orders), await box(payments)];

    expect(ordersAfter.x - ordersBefore.x).toBeGreaterThan(30);
    expect(Math.abs(paymentsAfter.x - paymentsBefore.x - (ordersAfter.x - ordersBefore.x))).toBeLessThan(2);
    expect(Math.abs(paymentsAfter.y - paymentsBefore.y - (ordersAfter.y - ordersBefore.y))).toBeLessThan(2);
    await expect(bar.getByText("1 change")).toBeVisible();

    // A selected card has a corner to drag; it grows, and the panel says its size.
    const catalog = map.getByRole("button", { name: /^catalog-db,/ });
    await catalog.click();
    const catalogBefore = await box(catalog);
    const corner = (await map.locator('[data-resize$=":catalog-db"]').boundingBox()) ?? {
      x: 0,
      y: 0,
      width: 0,
      height: 0,
    };
    await page.mouse.move(corner.x + corner.width / 2, corner.y + corner.height / 2);
    await page.mouse.down();
    await page.mouse.move(corner.x + 80, corner.y + 40, { steps: 8 });
    await page.mouse.up();

    expect((await box(catalog)).width).toBeGreaterThan(catalogBefore.width + 20);
    await expect(page.getByRole("button", { name: "Default size" })).toBeVisible();

    // Arrange lays the whole map out again as one more change, from a menu the keyboard reaches.
    await bar.getByRole("button", { name: "Arrange" }).click();
    const menu = page.getByRole("menu", { name: "Arrange the map" });
    await expect(menu.getByRole("menuitem")).toHaveCount(4);
    await page.keyboard.press("ArrowDown");
    await expect(menu.getByRole("menuitem", { name: /^Waterfall/ })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(menu).toBeHidden();
    await expect(bar.getByText("3 changes")).toBeVisible();
    expect(await scrollsSideways(page)).toBe(false);

    // Saved for everyone: the map read again keeps the larger card.
    await bar.getByRole("button", { name: "Save" }).click();
    await expect(bar).toBeHidden();
    expect((await box(catalog)).width).toBeGreaterThan(catalogBefore.width + 20);
  });
  test("moves, resizes, and renames a group, and the city keeps it where the map put it (VEY-224)", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name === "phone", "The map is edited on larger screens.");
    await answerApi(page, { look: "console" });
    await page.goto("/?tab=topology");

    const map = page.getByRole("region", { name: "Topology map" });
    await map.getByRole("button", { name: "Edit topology" }).click();
    const bar = map.getByRole("toolbar", { name: "Edit the topology" });
    const head = map.locator(`[data-group="sys-1"]`);
    const group = await head.getAttribute("data-group");
    const at = async () => (await head.boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 };

    await head.scrollIntoViewIfNeeded();
    // Dragging the heading moves the group.
    const before = await at();
    await page.mouse.move(before.x + 30, before.y + before.height / 2);
    await page.mouse.down();
    await page.mouse.move(before.x + 130, before.y + before.height / 2 + 80, { steps: 8 });
    await page.mouse.up();
    const after = await at();
    expect(after.x - before.x).toBeGreaterThan(30);
    await expect(bar.getByText("1 change")).toBeVisible();

    // Its corner resizes it; Alt and an arrow do it from the keyboard.
    const frame = map.locator(".topo-frame-resize").first();
    await frame.scrollIntoViewIfNeeded();
    const corner = (await frame.boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 };
    await page.mouse.move(corner.x + corner.width / 2, corner.y + corner.height / 2);
    await page.mouse.down();
    await page.mouse.move(corner.x + 120, corner.y + 60, { steps: 8 });
    await page.mouse.up();
    await head.focus();
    await page.keyboard.press("Alt+ArrowDown");
    await expect(bar.getByText("3 changes")).toBeVisible();

    // Double-clicking the heading puts its name in the panel, ready to type.
    await head.dblclick();
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.type("Shop front");
    await page.keyboard.press("Enter");
    await expect(head).toHaveAttribute("aria-label", /^Shop front,/);
    await page.screenshot({ path: testInfo.outputPath("topology-group-edit.png"), animations: "disabled" });

    const saved = page.waitForRequest(
      (request) => request.method() === "PUT" && request.url().endsWith("/api/v1/topology/catalog"),
    );
    await bar.getByRole("button", { name: "Save" }).click();
    const body = (await saved).postDataJSON() as {
      groupPlaces?: { grouping: string; id: string; width: number; height: number }[];
    };
    const place = body.groupPlaces?.find((one) => one.grouping === "system" && one.id === group);

    expect(place).toBeDefined();
    expect(place?.width ?? 0).toBeGreaterThan(160);
  });
  test("fills the window with the expanded map, however wide the drawing is", async ({ page }, testInfo) => {
    await answerApi(page, { look: "console" });
    await page.goto("/?expand=topology");

    const map = page.getByRole("region", { name: "Topology map" });
    const view = map.getByRole("group", { name: "Dependency map canvas" });
    await expect(view).toBeVisible();
    const window = page.viewportSize() ?? { width: 0, height: 0 };

    // The frame reaches the bottom of the window, with only its legend and the page's margin under the canvas; a wide
    // map is centred in it instead of leaving the bottom of the screen empty.
    await expect
      .poll(async () => {
        const frame = await map.locator(".topo-canvas").boundingBox();

        return frame ? window.height - (frame.y + frame.height) : Infinity;
      })
      .toBeLessThan(40);
    await page.screenshot({ path: testInfo.outputPath("topology-full.png"), animations: "disabled" });
    const canvas = (await view.boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 };
    expect(canvas.height).toBeGreaterThan(window.height * (onDesktop(testInfo) ? 0.5 : 0.3));
  });
});
