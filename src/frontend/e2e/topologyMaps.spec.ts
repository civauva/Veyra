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

  test("edits the map: adds a block, moves it, and saves", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === "phone", "Editing is not offered on a phone.");

    await answerApi(page, { look: "console" });
    await page.goto("/topology/production?range=1h");

    await page.getByRole("button", { name: "Edit", exact: true }).click();
    await expect(page).toHaveURL(/edit=1/);
    const toolbar = page.getByRole("toolbar", { name: "Edit the map" });

    await toolbar.getByRole("combobox", { name: "Kind of the new block" }).selectOption("vendor");
    await toolbar.getByRole("button", { name: "Add block" }).click();
    const name = page.getByRole("textbox", { name: "Name" });
    await name.fill("Twilio");

    const block = page.getByRole("button", { name: /^Twilio,/ });
    await block.focus();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");

    await toolbar.getByRole("button", { name: "Draw line" }).click();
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
    await toolbar.getByRole("button", { name: "Save" }).click();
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

    await page.getByRole("region", { name: "Topology map" }).getByRole("button", { name: /^payments-api,/ }).click();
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
        body: JSON.stringify({ tiles: [{ tile: "figures", size: "full" }, { tile: "topologyMap", size: "full" }] }),
      });
    });
    await page.goto("/?range=1h");

    const tile = page.getByRole("region", { name: "Topology" });
    await expect(tile.getByRole("button", { name: /^orders-api,/ })).toBeVisible();
    expect(await scrollsSideways(page)).toBe(false);

    await tile.getByRole("button", { name: /^orders-api,/ }).click();
    await expect(page).toHaveURL(/\/topology\/production\?block=[^&]+&range=1h/);
  });
});
