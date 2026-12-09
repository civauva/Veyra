import { expect, test, type Page } from "@playwright/test";

import type { HomeSnapshot } from "../src/api/types";
import { stormSnapshot } from "../src/home/testSnapshots";
import { answerApi } from "./api";

/** The storm, its first alert on the shop's orders-api, so the city has a building to burn and a way to draw. */
const shopStorm: HomeSnapshot = {
  ...stormSnapshot,
  alerts: stormSnapshot.alerts.map((alert) =>
    alert.name === "payments-gateway"
      ? { ...alert, block: "service:production/orders-api", name: "orders-api", service: "orders-api" }
      : alert,
  ),
};

/** Whether the page scrolls sideways. */
async function overflows(page: Page): Promise<boolean> {
  return page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
}

test.describe("City home (VEY-154, ADR 0052)", () => {
  test("draws the city with the first alert's way, its badges, and the figures", async ({ page }, testInfo) => {
    await answerApi(page, { look: "city", home: shopStorm });
    await page.goto("/");

    const city = page.getByRole("group", { name: /^The city by system:/ });
    await expect(city).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).toContainText("on fire");
    await expect(page.getByRole("region", { name: "Figures" })).toBeVisible();
    await expect(page.locator(".cm-path-line")).toHaveCount(1);
    await expect(page.locator(".cm-badge")).not.toHaveCount(0);
    expect(await overflows(page)).toBe(false);

    await page.screenshot({ path: testInfo.outputPath("city-home.png"), animations: "disabled", fullPage: true });
  });

  test("opens a building's drawer from the city, and Escape closes it", async ({ page }) => {
    await answerApi(page, { look: "city", home: shopStorm });
    await page.goto("/");

    await page.getByRole("button", { name: /^orders-api, Service/ }).click();
    const drawer = page.getByRole("dialog", { name: /^orders-api/ });
    await expect(drawer.getByRole("region", { name: "Depends on" })).toContainText("payments-api");
    await expect(drawer.getByRole("region", { name: "If it fails" })).toContainText("shop-web");
    // What the person may set to watch it (ADR 0068).
    const watch = drawer.getByRole("region", { name: "Watch it" });
    await expect(watch.getByRole("button", { name: "Follow", exact: true })).toBeVisible();
    await expect(watch.getByRole("link", { name: "Add uptime check" })).toBeVisible();
    await expect(watch.getByRole("link", { name: "Alert on its logs" })).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(drawer).toBeHidden();
  });

  test("opens a district's drawer from its name, and a block of it opens its own (VEY-211)", async ({
    page,
  }, testInfo) => {
    await answerApi(page, { look: "city", home: shopStorm });
    await page.goto("/");

    const name = page.getByRole("button", { name: "Billing, system district" });
    await name.focus();
    await page.keyboard.press("Enter");
    const drawer = page.getByRole("dialog", { name: /^Billing/ });
    await expect(drawer.getByText("System district")).toBeVisible();
    await expect(drawer.getByRole("region", { name: "If it fails" })).toBeVisible();
    expect(await overflows(page)).toBe(false);
    await page.screenshot({ path: testInfo.outputPath("city-district.png"), animations: "disabled" });

    await drawer.getByRole("region", { name: "Blocks" }).getByRole("button", { name: "payments-api" }).click();
    await expect(page.getByRole("dialog", { name: /^payments-api/ })).toBeVisible();
  });

  test("reaches every building with the keyboard and says its values", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === "phone", "Phones have no keyboard to tab with.");
    await answerApi(page, { look: "city", home: shopStorm });
    await page.goto("/");

    await page.getByRole("button", { name: /^shop-web,/ }).focus();
    await expect(page.getByRole("status").filter({ hasText: "shop-web" })).toContainText("Calls");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("dialog", { name: /^shop-web/ })).toBeVisible();
  });

  test("groups the districts by host in the Advanced view, with their health", async ({ page }, testInfo) => {
    await answerApi(page, { look: "city", view: "advanced", home: shopStorm });
    await page.goto("/");

    await page.getByRole("group", { name: "Districts by" }).getByRole("button", { name: "Host" }).click();
    await expect(page.getByRole("group", { name: /^The city by host:/ })).toBeVisible();
    await expect(page.getByRole("region", { name: "Districts · by host" })).toContainText("No host");
    expect(await overflows(page)).toBe(false);

    await page.screenshot({
      path: testInfo.outputPath("city-home-advanced.png"),
      animations: "disabled",
      fullPage: true,
    });
  });

  test("draws the city at night in the dark theme", async ({ page }, testInfo) => {
    await answerApi(page, { look: "city", view: "advanced", home: shopStorm });
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto("/");

    await expect(page.locator(".cm-bld.ok .cm-top").first()).toHaveCSS("fill", "rgb(52, 66, 94)");
    await page.screenshot({ path: testInfo.outputPath("city-home-night.png"), animations: "disabled", fullPage: true });
  });

  test("opens the city at 100% on the first alert on a phone, under Needs you", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "phone", "Larger screens open the city fitted.");
    await answerApi(page, { look: "city", home: shopStorm });
    await page.goto("/");

    await expect(page.getByRole("group", { name: "Zoom" }).locator(".zc-zoom")).toHaveText("100%");
    const needs = await page.getByRole("region", { name: "Needs you" }).boundingBox();
    const city = await page.getByRole("region", { name: "The city" }).boundingBox();
    expect(needs && city && needs.y < city.y).toBe(true);

    await page.getByRole("region", { name: "The city" }).screenshot({
      path: testInfo.outputPath("city-home-phone-city.png"),
      animations: "disabled",
    });
  });

  test("lets an Admin move and resize a district, saved for the map too (VEY-224)", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name === "phone", "The city is edited on larger screens, as the map is.");
    await answerApi(page, { look: "city", view: "advanced", home: shopStorm });
    await page.goto("/");

    await page.getByRole("button", { name: "Edit", exact: true }).click();
    const bar = page.getByRole("toolbar", { name: /^Edit the/ });
    const city = page.getByRole("region", { name: "The city" });
    const district = city.locator(`[data-group="sys-1"]`);
    const group = await district.getAttribute("data-group");
    const at = async () => (await district.boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 };

    await district.scrollIntoViewIfNeeded();
    // Dragging a district's name moves the district, its buildings with it.
    const before = await at();
    await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2);
    await page.mouse.down();
    await page.mouse.move(before.x + before.width / 2 + 120, before.y + before.height / 2 + 60, { steps: 8 });
    await page.mouse.up();
    const after = await at();
    expect(Math.abs(after.x - before.x) + Math.abs(after.y - before.y)).toBeGreaterThan(20);

    // The keyboard does it too: Alt and an arrow make the focused district larger.
    await district.focus();
    await page.keyboard.press("Alt+ArrowRight");
    await expect(bar.getByText(/2 changes/)).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath("city-edit.png"), animations: "disabled" });

    const saved = page.waitForRequest(
      (request) => request.method() === "PUT" && request.url().endsWith("/api/v1/topology/catalog"),
    );
    await page.getByRole("button", { name: /^Save/ }).click();
    const body = (await saved).postDataJSON() as {
      groupPlaces?: { grouping: string; id: string; width: number }[];
      blockPlaces?: { grouping: string; id: string }[];
    };

    // The first edit places every group and block, so the map draws the same city.
    const place = body.groupPlaces?.find((one) => one.grouping === "system" && one.id === group);
    expect(place).toBeDefined();
    expect(body.blockPlaces?.length ?? 0).toBeGreaterThan(0);
  });
});
