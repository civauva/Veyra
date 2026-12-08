import { expect, test, type Page } from "@playwright/test";

import { checkoutId } from "../src/traces/testTraces";
import { answerApi, answerInstruments } from "./api";

/**
 * The marks on the page that break the mark contract (ADR 0058): a mark that takes the focus or a click but leads
 * nowhere, or a link without an address. The same rules as `expectNoDeadMarks`, run in the browser.
 */
async function deadMarks(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const problems: string[] = [];

    for (const mark of document.querySelectorAll("[data-mark]")) {
      const lead = mark.getAttribute("data-lead");
      const reachable = mark.matches("a[href], button, [role=button], [role=link], [tabindex]");
      const name = `${mark.getAttribute("data-mark")} "${mark.getAttribute("aria-label") ?? mark.textContent ?? ""}"`;

      if ((lead === "none" || lead === null) && reachable) {
        problems.push(`${name} can be focused but leads nowhere`);
      }

      if (lead === "href" && !(mark.getAttribute("href") ?? "").replace("#", "")) {
        problems.push(`${name} is a link without an address`);
      }
    }

    return problems;
  });
}

/** Whether the page is wider than the window. */
async function scrollsSideways(page: Page): Promise<boolean> {
  return page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
}

test.describe("A service's routes and a route's own page (ADR 0058, sketches a1 and a2)", () => {
  for (const scheme of ["light", "dark"] as const) {
    test(`the Routes area maps every request's time and lists every route, in the ${scheme} theme`, async ({
      page,
    }, testInfo) => {
      await page.emulateMedia({ colorScheme: scheme });
      await answerApi(page, { look: "console" });
      await answerInstruments(page);
      await page.goto("/services/payments-gateway/routes?range=1h&environment=production");

      await expect(page.getByRole("application", { name: /^Every request's time/ })).toBeVisible();
      const table = page.getByRole("table", { name: "Routes of payments-gateway" });
      await expect(table.getByRole("link", { name: /POST \/orders/ })).toBeVisible();
      expect(await deadMarks(page)).toEqual([]);
      expect(await scrollsSideways(page)).toBe(false);
      await page.screenshot({ path: testInfo.outputPath(`routes-${scheme}.png`), fullPage: true });

      // A heading sorts on the server and keeps the order in the address.
      await table.getByRole("link", { name: "Calls/min" }).click();
      await expect(page).toHaveURL(/sort=requests\.desc/);

      // A row opens the route's own page in the same range.
      await table.getByRole("link", { name: /POST \/orders/ }).click();
      await expect(page).toHaveURL(/\/services\/payments-gateway\/routes\/POST%20%2Forders\?/);
      await expect(page.getByRole("link", { name: "← All routes" })).toBeVisible();
    });

    test(`a route's page says how it does and opens each request, in the ${scheme} theme`, async ({
      page,
    }, testInfo) => {
      await page.emulateMedia({ colorScheme: scheme });
      await answerApi(page, { look: "console" });
      await answerInstruments(page);
      // The hour the instruments' answers are of, so the dots fall inside the window.
      await page.goto(
        "/services/checkout/routes/POST%20%2Forders?from=2026-11-10T11:00:00Z&to=2026-11-10T12:00:00Z&environment=production",
      );

      await expect(page.getByRole("heading", { level: 1, name: "checkout" })).toBeVisible();
      await expect(page.getByText(/POST \/orders answers in/)).toBeVisible();
      await expect(page.getByRole("application", { name: /^Each request/ })).toBeVisible();
      await expect(page.getByRole("group", { name: /^Where the time goes/ })).toBeVisible();
      const requests = page.getByRole("table", { name: "Requests" });
      await expect(requests.getByRole("row").nth(1)).toBeVisible();
      expect(await deadMarks(page)).toEqual([]);
      expect(await scrollsSideways(page)).toBe(false);
      await page.screenshot({ path: testInfo.outputPath(`route-${scheme}.png`), fullPage: true });

      // The trail leads back to the service's routes.
      const trail = page.getByRole("navigation", { name: "Where you are" });
      await expect(trail.getByRole("link", { name: "Routes" })).toHaveAttribute(
        "href",
        /^\/services\/checkout\/routes/,
      );

      // A request opens its trace.
      await requests.getByRole("link").first().click();
      await expect(page).toHaveURL(/\/traces\/[0-9a-f]{32}\?/);
    });
  }

  test("a finger swiping up over the route's dot chart scrolls the page on a phone", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "phone", "A swipe is a phone's");
    await answerApi(page, { look: "console" });
    await answerInstruments(page);
    await page.goto(
      "/services/checkout/routes/POST%20%2Forders?from=2026-11-10T11:00:00Z&to=2026-11-10T12:00:00Z&environment=production",
    );
    const chart = page.getByRole("application", { name: /^Each request/ });
    await expect(chart).toBeVisible();
    await chart.scrollIntoViewIfNeeded();

    // How far the page and every box around the chart have scrolled: the shell scrolls each screen in its own area.
    const scrolled = () =>
      chart.evaluate((element) => {
        let total = window.scrollY;

        for (let box = element.parentElement; box; box = box.parentElement) {
          total += box.scrollTop;
        }

        return total;
      });
    const before = await scrolled();
    const box = await chart.boundingBox();
    const x = Math.round((box?.x ?? 0) + (box?.width ?? 0) / 2);
    const y = Math.round((box?.y ?? 0) + (box?.height ?? 0) * 0.8);
    const cdp = await page.context().newCDPSession(page);

    // A real touch swipe up, which the browser scrolls unless the chart keeps the gesture to itself.
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });

    for (let step = 1; step <= 10; step += 1) {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y - step * 20 }] });
    }

    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });

    await expect.poll(scrolled).toBeGreaterThan(before + 100);
  });

  test("a service without request durations shows its Simple part and says why", async ({ page }) => {
    await answerApi(page, { look: "console" });
    await page.goto("/services/payments-gateway/routes?range=1h&environment=production");

    await expect(page.getByText(/payments-gateway sends no request durations/)).toBeVisible();
    await expect(page.getByRole("alert")).toHaveCount(0);
  });

  test("a service that sends only traces lists its routes' calls from them", async ({ page }) => {
    await answerApi(page, { look: "console" });
    // No request metrics at all: the service's own figures are not found.
    await page.route(
      (url) => url.pathname === "/api/v1/metrics/services/shop-traces",
      (route) => route.fulfill({ status: 404, json: { title: "Not found" } }),
    );
    await page.goto("/services/shop-traces/routes?range=1h");

    await expect(page.getByText(/shop-traces sends no request metrics/)).toBeVisible();
    const route = page.getByRole("article", { name: "POST /checkout/confirm" });
    await expect(route).toBeVisible();
    await expect(route.getByRole("table", { name: "Database statements" }).getByRole("link").first()).toHaveAttribute(
      "href",
      /^\/explore\/traces\?/,
    );
    expect(await deadMarks(page)).toEqual([]);
  });
});

test.describe("A trace's view in the address (ADR 0058, sketch a3)", () => {
  test("the span and the zoom come from the address, and a value opens its traces", async ({ page }) => {
    await answerApi(page, { look: "console" });
    await page.goto(`/traces/${checkoutId}?range=1h&span=0000000000000003&zoom=0.25~0.75`);

    const span = page.getByRole("region", { name: "POST /authorize" });
    await expect(span).toBeVisible();
    await expect(page.getByText(/^Zoomed to /)).toBeVisible();
    expect(await deadMarks(page)).toEqual([]);
    expect(await scrollsSideways(page)).toBe(false);

    await expect(span.getByRole("link", { name: "504" })).toHaveAttribute(
      "href",
      /^\/explore\/traces\?q=http\.response\.status_code%3A504&range=1h$/,
    );
    await expect(span.getByRole("link", { name: "504" })).toHaveAttribute(
      "title",
      "Find the traces with this http.response.status_code",
    );

    await page.getByRole("button", { name: "Reset zoom" }).click();
    await expect(page).not.toHaveURL(/zoom=/);
    await expect(page).toHaveURL(/span=0000000000000003/);
  });
});
