import { expect, test, type Page } from "@playwright/test";

import { answerApi } from "./api";
import { onDesktop } from "./sizes";

/*
 * The topology maps (ADR 0078, VEY-228): /topology opens the first map, a block opens its panel, a suggestion is added
 * with a click, and the map is edited and saved, at every size and without the page scrolling sideways. On a phone
 * the map is a list by zone, and editing is not offered.
 */

/** Whether the page, or any screen's own scrolling area, is wider than the window. */
async function scrollsSideways(page: Page): Promise<boolean> {
  return page.evaluate(
    () =>
      document.documentElement.scrollWidth > window.innerWidth ||
      [...document.querySelectorAll("main")].some((main) => main.scrollWidth > main.clientWidth + 1),
  );
}

test.describe("Topology maps (VEY-228)", () => {
  test("opens the first map, selects a block, and adds a suggestion", async ({ page }, testInfo) => {
    await answerApi(page, { look: "console" });
    await page.goto("/topology?range=1h");

    await expect(page).toHaveURL(/\/topology\/production\?range=1h/);
    await expect(page.getByRole("heading", { name: "Production platform", level: 1 })).toBeVisible();
    await expect(page.getByText("1 critical", { exact: true })).toBeVisible();

    const desktop = onDesktop(testInfo);
    const phone = testInfo.project.name === "phone";

    if (phone) {
      await page.screenshot({ path: testInfo.outputPath("topology-map-phone.png"), animations: "disabled" });
      await page
        .getByRole("region", { name: "App tier" })
        .getByRole("button", { name: /^orders-api/ })
        .click();
    } else {
      const map = page.getByRole("region", { name: "Topology map" });
      await expect(map.getByRole("button", { name: /^orders-api,/ })).toBeVisible();

      if (desktop && testInfo.project.name === "desktop") {
        await page.screenshot({ path: testInfo.outputPath("topology-map.png"), animations: "disabled" });
      }

      await map.getByRole("button", { name: /^orders-api,/ }).click();
    }

    const side = page.getByRole("complementary", { name: "Selected" });
    await expect(side.getByRole("heading", { name: "orders-api" })).toBeVisible();
    await expect(side.getByRole("link", { name: "Open orders-api" })).toHaveAttribute(
      "href",
      "/services/orders-api?environment=production&range=1h",
    );
    await expect(page).toHaveURL(/block=orders/);

    if (!phone) {
      // The panel sits beside the map on a desktop, and under it on a tablet.
      const canvas = await page.locator(".tm-canvas").boundingBox();
      const panel = await side.boundingBox();

      if (desktop) {
        expect(panel?.x ?? 0).toBeGreaterThan((canvas?.x ?? 0) + (canvas?.width ?? 0) - 1);
      } else {
        expect(panel?.y ?? 0).toBeGreaterThan((canvas?.y ?? 0) + (canvas?.height ?? 0) - 1);
      }
    }

    expect(await scrollsSideways(page)).toBe(false);

    // A suggestion is added only with a click, and the map draws it once saved.
    await page.getByRole("button", { name: "Review →" }).click();
    const review = page.getByRole("complementary", { name: "Suggestions" });
    await review.getByRole("button", { name: "Add shop-web to catalog-api" }).click();
    await expect(page.getByText("shop-web → catalog-api is on the map.")).toBeVisible();
    await expect(page.getByText("1 dependency", { exact: true })).toBeVisible();

    if (!phone) {
      await expect(page.getByRole("button", { name: /^catalog-api,/ })).toBeVisible();
    }

    expect(await scrollsSideways(page)).toBe(false);
  });

  test("adds a suggestion while editing: its block comes into view and leaves the list", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === "phone", "Editing is not offered on a phone.");

    await answerApi(page, { look: "console" });
    await page.goto("/topology/production?range=1h&edit=1&review=1");

    const review = page.getByRole("complementary", { name: "Suggestions" });
    await review.getByRole("button", { name: "Add shop-web to catalog-api" }).click();

    await expect(page.getByText("shop-web → catalog-api is drawn. Save keeps it.")).toBeVisible();
    await expect(review.getByRole("button", { name: "Add shop-web to catalog-api" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^catalog-api,/ })).toBeInViewport();
    expect(await scrollsSideways(page)).toBe(false);
  });

  test("map tools: selects many, drags them, resizes, and arranges with a preview (VEY-231)", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name === "phone", "Editing is not offered on a phone.");

    await answerApi(page, { look: "console" });
    await page.goto("/topology/production?range=1h&edit=1");

    const web = page.getByRole("button", { name: /^shop-web,/ });
    const orders = page.getByRole("button", { name: /^orders-api,/ });
    await web.click();
    await orders.click({ modifiers: ["Shift"] });
    const strip = page.getByRole("group", { name: "What is selected" });
    await expect(strip).toContainText("2 selected");

    // Dragging one moves both by the same distance.
    const webBefore = await web.boundingBox();
    const ordersBefore = await orders.boundingBox();
    if (!webBefore || !ordersBefore) {
      throw new Error("The cards are not drawn.");
    }
    await page.mouse.move(webBefore.x + 40, webBefore.y + 20);
    await page.mouse.down();
    await page.mouse.move(webBefore.x + 40, webBefore.y + 90, { steps: 6 });
    await page.mouse.up();
    const webAfter = await web.boundingBox();
    const ordersAfter = await orders.boundingBox();
    expect(Math.round((webAfter?.y ?? 0) - webBefore.y)).toBe(Math.round((ordersAfter?.y ?? 0) - ordersBefore.y));
    expect((webAfter?.y ?? 0) - webBefore.y).toBeGreaterThan(20);

    // One block has handles; its corner makes it bigger.
    await page.getByRole("button", { name: /^Stripe,/ }).click();
    const stripe = page.getByRole("button", { name: /^Stripe,/ });
    const small = await stripe.boundingBox();
    const corner = page.locator('[data-handle="se"]');
    const handle = await corner.boundingBox();
    if (!small || !handle) {
      throw new Error("The handle is not drawn.");
    }
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
    await page.mouse.down();
    await page.mouse.move(handle.x + 60, handle.y + 30, { steps: 6 });
    await page.mouse.up();
    expect((await stripe.boundingBox())?.width ?? 0).toBeGreaterThan(small.width + 20);

    // Right-click opens what applies to the block.
    await stripe.click({ button: "right" });
    await expect(page.getByRole("menu", { name: "The block" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toHaveCount(0);

    // Arrange shows a preview first, then Apply keeps it as one Undo.
    await page.getByRole("button", { name: "Arrange" }).click();
    await page.getByRole("menuitem", { name: /^Flow, by calls/ }).click();
    const preview = page.getByRole("region", { name: "Preview" });
    await expect(preview).toContainText("Arrange the whole map");
    if (testInfo.project.name === "desktop") {
      await page.screenshot({ path: testInfo.outputPath("topology-map-arrange-preview.png") });
    }
    await preview.getByRole("button", { name: "Apply" }).click();
    await expect(preview).toHaveCount(0);
    expect(await scrollsSideways(page)).toBe(false);
  });

  test("detect: seen lines are drawn dashed while editing and kept with a click", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === "phone", "Editing is not offered on a phone.");

    await answerApi(page, { look: "console" });
    await page.goto("/topology/production?range=1h&edit=1&review=1");

    const keep = page.getByRole("button", { name: /^Keep payments-api calls orders-db/ });
    await expect(keep).toBeVisible();
    await expect(page.getByRole("complementary").getByText("Check the map")).toBeVisible();
    if (testInfo.project.name === "desktop") {
      await page.screenshot({ path: testInfo.outputPath("topology-map-detect.png") });
    }
    await keep.click();
    await expect(keep).toHaveCount(0);
  });

  test("edits the map: adds a block, moves it, and saves", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === "phone", "Editing is not offered on a phone.");

    await answerApi(page, { look: "console" });
    await page.goto("/topology/production?range=1h");

    await page.getByRole("button", { name: "Edit", exact: true }).click();
    await expect(page).toHaveURL(/edit=1/);
    const toolbar = page.getByRole("toolbar", { name: "Edit the map" });

    await toolbar.getByRole("button", { name: "Block" }).click();
    await toolbar.getByRole("menuitem", { name: "Vendor" }).click();
    const name = page.getByRole("textbox", { name: "Name" });
    await name.fill("Twilio");

    const block = page.getByRole("button", { name: /^Twilio,/ });
    await block.focus();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");

    await toolbar.getByRole("button", { name: "Line" }).click();
    await page.getByRole("button", { name: /^payments-api,/ }).click();
    await block.click();
    await expect(page.getByRole("button", { name: "payments-api calls Twilio, drawn only" })).toBeAttached();

    if (testInfo.project.name === "desktop") {
      await page.screenshot({ path: testInfo.outputPath("topology-map-edit.png"), animations: "disabled" });
    }

    expect(await scrollsSideways(page)).toBe(false);

    const saved = page.waitForRequest(
      (request) => request.method() === "PUT" && request.url().includes("/api/v1/topology/maps/production"),
    );
    // Save sits in the map's header since the tools moved to their strip (VEY-231).
    await page.getByRole("button", { name: "Save", exact: true }).click();
    const sent = (await saved).postDataJSON() as {
      version: number;
      blocks: { name: string; y: number; kind: string }[];
      lines: { from: string; to: string }[];
    };

    expect(sent.version).toBe(3);
    expect(sent.blocks.find((one) => one.name === "Twilio")).toMatchObject({ kind: "vendor", y: 56 });
    await expect(page.getByText("The map is saved.")).toBeVisible();
    await expect(page).not.toHaveURL(/edit=1/);
    await expect(page.getByRole("button", { name: /^Twilio,/ })).toBeVisible();
  });

  test("adds a block from the dependency map's own page to a topology map", async ({ page }, testInfo) => {
    await answerApi(page, { look: "console" });
    await page.goto("/dependencies?range=1h");

    await expect(page.getByRole("heading", { level: 1, name: /Dependency map/ })).toBeVisible();
    expect(await scrollsSideways(page)).toBe(false);

    if (testInfo.project.name === "phone") {
      // On a phone the map is a list; selecting a block there is the map's own test.
      return;
    }

    await page
      .getByRole("region", { name: "Topology map" })
      .getByRole("button", { name: /^payments-api,/ })
      .click();
    await page.getByRole("button", { name: "+ Add to topology" }).click();
    await expect(page.getByRole("combobox", { name: "Map" })).toHaveValue("production");
    await page.getByRole("checkbox", { name: "What it calls" }).uncheck();
    await page.getByRole("button", { name: "Add", exact: true }).click();

    await expect(page.getByRole("status").filter({ hasText: "Added" })).toContainText("to Production platform");
    await page.getByRole("link", { name: "Open Production platform →" }).click();
    await expect(page).toHaveURL(/\/topology\/production\?range=1h/);
  });

  test("draws a topology map on the Overview's Topology tile", async ({ page }) => {
    await answerApi(page, { look: "console" });
    await page.goto("/");
    await page.evaluate(async () => {
      await fetch("/api/v1/overview/layout", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tiles: [
            { tile: "figures", size: "full" },
            { tile: "topologyMap", size: "full", height: "third" },
          ],
        }),
      });
    });
    await page.goto("/?range=1h");

    const tile = page.getByRole("region", { name: "Topology" });
    await expect(tile.getByRole("button", { name: /^orders-api,/ })).toBeVisible();
    expect(await scrollsSideways(page)).toBe(false);

    // A tile with a height (ADR 0050) fits the whole map into it, so the tile cuts nothing off at the bottom.
    const tileBox = await tile.boundingBox();
    const canvas = await tile.getByLabel("Topology map canvas").boundingBox();
    expect(canvas && tileBox && canvas.y + canvas.height <= tileBox.y + tileBox.height).toBe(true);

    await tile.getByRole("button", { name: /^orders-api,/ }).click();
    await expect(page).toHaveURL(/\/topology\/production\?block=[^&]+&range=1h/);
  });
});
