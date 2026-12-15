import { expect, test, type Page } from "@playwright/test";

import { answerApi } from "./api";

/*
 * The Overview opens in one go (VEY-171): every read is made once, for the environment it shows, and nothing on the
 * page moves while its parts arrive. Each answer takes a quarter of a second, as a real server's might, so a page that
 * drew itself piece by piece would show it here.
 */

/** How long each answer takes. */
const answerMs = 250;

/** One layout shift: how much the page moved, and what moved. */
interface Shift {
  value: number;
  moved: string[];
}

/**
 * Answers the API as a real server would, a little later, and records the reads made.
 *
 * @param page - The page.
 * @returns The reads made, as paths with their environment.
 */
async function slowApi(page: Page): Promise<string[]> {
  const reads: string[] = [];

  await page.route("**/api/v1/**", async (route) => {
    const url = new URL(route.request().url());

    if (route.request().method() === "GET") {
      reads.push(`${url.pathname} ${url.searchParams.get("environment") ?? ""}`.trim());
    }

    await new Promise((resolve) => setTimeout(resolve, answerMs));
    await route.fallback();
  });

  return reads;
}

/** Records every layout shift from the start of each page load, with the elements that moved. */
async function watchShifts(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const shifts: { value: number; moved: string[] }[] = [];
    (window as unknown as { shifts: typeof shifts }).shifts = shifts;

    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as unknown as { value: number; sources: { node?: Node }[] }[]) {
        shifts.push({
          value: entry.value,
          moved: entry.sources.map((source) =>
            source.node instanceof Element
              ? `${source.node.closest("[data-tile]")?.getAttribute("data-tile") ?? ""} ${source.node.tagName}.${[...source.node.classList].join(".")}`
              : "",
          ),
        });
      }
    }).observe({ type: "layout-shift", buffered: true });
  });
}

/**
 * Opens the Overview and waits until it has settled.
 *
 * @param page - The page.
 * @returns The layout shifts of the load.
 */
async function openOverview(page: Page): Promise<Shift[]> {
  await page.goto("/");
  await expect(page.locator(".ov-board")).toBeVisible();
  await expect(page.locator(".ov-board")).not.toHaveAttribute("data-waiting");
  await expect(page.getByRole("region", { name: "Services" })).toContainText("orders-api");
  // Long enough for a part that arrives late to move the page, were it to.
  await page.waitForTimeout(1500);

  return page.evaluate(() => (window as unknown as { shifts: Shift[] }).shifts);
}

test.describe("Overview load (VEY-171)", () => {
  test("reads each part once, for production, and the board never moves", async ({ page }) => {
    await answerApi(page, { look: "console" });
    await watchShifts(page);
    const reads = await slowApi(page);

    const shifts = await openOverview(page);

    // Nothing was read for every environment and then again for production.
    expect(reads.filter((read) => read.split(" ")[0] === "/api/v1/overview")).toEqual(["/api/v1/overview production"]);
    // The list tiles take their rows from that one read (VEY-173).
    expect(reads.filter((read) => read.startsWith("/api/v1/resources/"))).toEqual([]);

    // A first visit in a browser may nudge the top bar as the environment's name arrives; the board never moves.
    expect(shifts.flatMap((shift) => shift.moved).filter((moved) => moved.includes(".ov-"))).toEqual([]);
  });

  test("opens without moving anything on a later visit", async ({ page }) => {
    await answerApi(page, { look: "console" });
    await watchShifts(page);
    await page.goto("/");
    await expect(page.locator(".ov-board")).not.toHaveAttribute("data-waiting");
    const reads = await slowApi(page);

    const shifts = await page.reload().then(() => openOverview(page));

    // Nothing moves that anyone could see. A font arriving may nudge a glyph by a fraction of a pixel, as Linux's do
    // (VEY-243): shifts below a thousandth of what counts as a good page (0.1) are not movement.
    expect(shifts.filter((shift) => shift.value >= 0.0001)).toEqual([]);
    expect(reads.filter((read) => read.startsWith("/api/v1/overview "))).toEqual(["/api/v1/overview production"]);
  });

  test("shows the busy box over the board while a slow first read is still out", async ({ page }) => {
    await answerApi(page, { look: "console" });
    let release = () => {};
    const open = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(
      (url) => url.pathname === "/api/v1/overview",
      async (route) => {
        await open;
        await route.fallback();
      },
    );
    await page.goto("/");

    const busy = page.getByRole("status").filter({ hasText: "Reading the overview…" });
    await expect(busy.locator(".busy-card")).toBeVisible();
    await expect(page.locator(".ov-board")).toBeHidden();

    release();

    await expect(page.locator(".ov-board")).toBeVisible();
    await expect(busy).toHaveCount(0);
  });
});
