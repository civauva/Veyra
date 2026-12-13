import { expect, test } from "@playwright/test";

import { answerApi } from "./api";

test.describe("Console Overview (VEY-73)", () => {
  test("shows the figures, the panels, and the tables of the reference, without scrolling sideways", async ({
    page,
  }) => {
    await answerApi(page, { look: "console" });
    // Every panel of the reference shows in the Advanced view; Simple keeps Veyra's plumbing out (VEY-83).
    await page.addInitScript(() => localStorage.setItem("veyra.view", "advanced"));
    await page.goto("/");

    const figures = page.getByRole("region", { name: "Figures" });
    await expect(figures).toContainText("1.24M");
    await expect(figures).toContainText("99.95%");

    for (const panel of [
      "Needs attention",
      "Request activity",
      "Telemetry ingestion",
      "Applications",
      "Infrastructure",
      "SQL Server databases",
      "Pipeline executions",
      "Host resource trends",
      "Collector health",
    ]) {
      await expect(page.getByRole("region", { name: panel })).toBeVisible();
    }

    await expect(page.getByRole("region", { name: "SQL Server databases" })).toContainText("Backup late");
    const sideways = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(sideways).toBe(false);
  });

  test("fits every table in its tile without scrolling sideways (VEY-80, ADR 0046)", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === "phone", "The phone is checked with every tile at every size below.");
    await answerApi(page, { look: "console" });

    for (const width of [testInfo.project.name === "tablet" ? 1024 : 1440, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/");
      await expect(page.getByRole("region", { name: "Applications" })).toContainText("payments-gateway");
      await expect(page.getByRole("region", { name: "SQL Server databases" })).toContainText("Backup late");

      const cut = await page.evaluate(() =>
        [...document.querySelectorAll(".ov-scroll")]
          .filter((box) => box.scrollWidth > box.clientWidth + 1)
          .map((box) => box.closest("section")?.getAttribute("aria-labelledby")),
      );
      expect(cut, `at ${width} pixels`).toEqual([]);
    }
  });

  test("fills a large screen and asks for as many rows as fit (VEY-81)", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "The large screens are set here; tablets and phones scroll.");
    await answerApi(page, { look: "console", view: "advanced" });
    await page.setViewportSize({ width: 2560, height: 2160 });
    const asked: string[] = [];
    page.on("request", (request) => asked.push(request.url()));
    // The board of before the map and the flow, so its rows of tables have the screen's spare height (ADR 0046).
    await page.goto("/");
    await page.evaluate(async () => {
      const tiles = [
        "needs",
        "activity",
        "ingestion",
        "applications",
        "infrastructure",
        "databases",
        "pipelines",
        "hostTrends",
        "collectors",
      ];
      await fetch("/api/v1/overview/layout", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tiles: [{ tile: "figures", size: "full" }, ...tiles.map((tile) => ({ tile, size: "small" }))],
        }),
      });
    });
    await page.reload();
    await expect(page.getByRole("region", { name: "Applications" })).toContainText("payments-gateway");

    await expect
      .poll(() =>
        asked.some((url) => url.includes("/api/v1/overview?") && Number(new URL(url).searchParams.get("services")) > 8),
      )
      .toBe(true);
    await expect
      .poll(() =>
        asked.some(
          (url) => url.includes("/api/v1/overview?") && Number(new URL(url).searchParams.get("pipelines")) > 8,
        ),
      )
      .toBe(true);

    const band = await page.evaluate(() => {
      const screen = document.querySelector(".ov");
      const stage = screen?.querySelector(".hl-below > .ov-stage");
      const last = stage?.querySelector(":scope > .ov-board");

      if (!screen || !stage || !last) {
        return Number.POSITIVE_INFINITY;
      }

      // The board reaches the foot of the screen, less what follows it: Coming up and Veyra itself (ADR 0081).
      const below = stage.parentElement;
      const after = [...(below?.children ?? [])].slice([...(below?.children ?? [])].indexOf(stage) + 1);
      const gap = below ? parseFloat(getComputedStyle(below).rowGap) || 0 : 0;
      const rest = after.reduce((sum, part) => sum + part.getBoundingClientRect().height + gap, 0);
      const foot = screen.getBoundingClientRect().bottom - parseFloat(getComputedStyle(screen).paddingBottom) - rest;

      return foot - last.getBoundingClientRect().bottom;
    });
    expect(band).toBeLessThan(2);
  });

  test("opens the details behind a tile, a chart, and a row, keeping the range (VEY-82)", async ({ page }) => {
    await answerApi(page, { look: "console" });
    await page.goto("/?range=7d");
    const figures = page.getByRole("region", { name: "Figures" });
    await expect(figures).toContainText("1.24M");

    await figures.locator(".ov-figure", { hasText: "Error rate" }).locator(".ov-figure-value").click({ force: true });
    // The error rate rose, so the red figure opens the service with the most errors, not a list (ADR 0058).
    await expect(page).toHaveURL(/\/services\/payments-gateway\?environment=production&range=7d$/);

    await page.goto("/?range=7d");
    // A click on the chart opens its moment: the hosts over that step (ADR 0058). The title opens the whole range.
    await page.getByRole("region", { name: "Host resource trends" }).locator("svg").first().click({ force: true });
    await expect(page).toHaveURL(/\/hosts\?from=[^&]+&to=[^&]+$/);

    await page.goto("/?range=7d");
    await page
      .getByRole("region", { name: "Host resource trends" })
      .getByRole("link", { name: "Host resource trends" })
      .click();
    await expect(page).toHaveURL(/\/hosts\?range=7d$/);

    await page.goto("/?range=7d");
    const applications = page.getByRole("region", { name: "Applications" });
    await applications
      .getByRole("row", { name: /payments-gateway/ })
      .locator("td")
      .last()
      .click({ force: true });
    await expect(page).toHaveURL(/\/services\/payments-gateway/);
  });

  test("opens an alert at how to fix it, scrolled into view and pulsing (VEY-83)", async ({ page }) => {
    await answerApi(page, { look: "console" });
    await page.goto("/");

    await page.getByRole("link", { name: "What it means and how to fix it" }).click();

    await expect(page).toHaveURL(/\/alerts\/[^/]+#fix$/);
    const fix = page.locator("#fix");
    await expect(fix).toHaveClass(/pulse-once/);
    await expect(fix).toBeInViewport();
  });

  test("shows the moment under the pointer on a chart, and still opens the panel on a click (VEY-83)", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name === "phone", "A phone has no pointer to hover with.");
    await answerApi(page, { look: "console" });
    await page.goto("/");
    const activity = page.getByRole("region", { name: "Request activity" });
    const plot = activity.locator(".line-chart-plot");
    await expect(plot).toBeVisible();
    // The verdict comes first (ADR 0081), so the chart may start below the fold.
    await plot.scrollIntoViewIfNeeded();

    const box = await plot.boundingBox();
    expect(box).not.toBeNull();
    await page.mouse.move((box?.x ?? 0) + (box?.width ?? 0) * 0.6, (box?.y ?? 0) + (box?.height ?? 0) / 2);
    const tip = activity.getByRole("status");
    await expect(tip).toContainText("Requests");
    await expect(tip).toContainText("Server errors");

    await page.getByRole("region", { name: "Telemetry ingestion" }).getByRole("application").hover();
    await expect(page.getByRole("region", { name: "Telemetry ingestion" }).getByRole("status")).toContainText("Logs");

    await plot.click();
    await expect(page).toHaveURL(/\/explore\/traces/);
  });

  test("keeps Veyra's plumbing to the Advanced view, chosen from the lens (VEY-83)", async ({ page }) => {
    await answerApi(page, { look: "console", view: "simple" });
    await page.goto("/");
    await expect(page.getByRole("region", { name: "Applications" })).toBeVisible();
    await expect(page.getByRole("region", { name: "Collector health" })).toBeHidden();
    await expect(page.getByRole("region", { name: "Telemetry ingestion" })).toBeHidden();

    await page.getByRole("button", { name: "Simple view" }).click();
    await page.getByRole("menuitemradio", { name: /^Advanced/ }).click();

    await expect(page.getByRole("region", { name: "Collector health" })).toBeVisible();
    await expect(page.getByRole("region", { name: "Telemetry ingestion" })).toBeVisible();
  });

  test("keeps the lens on a row with others: the top bar, or the trail's row on a phone", async ({ page }) => {
    await answerApi(page, { look: "console", view: "simple" });
    await page.goto("/");
    const lens = await page.getByRole("button", { name: "Simple view" }).boundingBox();
    const trail = await page.getByRole("navigation", { name: "Where you are" }).boundingBox();
    const top = await page.locator(".cn-top").boundingBox();
    if (!lens || !trail || !top) {
      throw new Error("The lens, the trail, or the top bar is not drawn.");
    }

    // The lens's middle lies within the top bar or within the trail's row, never on a row of its own.
    const middle = lens.y + lens.height / 2;
    const within = (box: { y: number; height: number }) => middle >= box.y && middle <= box.y + box.height;
    expect(within(top) || within(trail)).toBe(true);
  });

  test("asks the server once for the whole Overview, in the shared range", async ({ page }) => {
    await answerApi(page, { look: "console" });
    const asked = page.waitForRequest((request) => request.url().includes("/api/v1/overview?"));
    await page.goto("/?range=7d");

    const url = new URL((await asked).url());
    const days =
      (Date.parse(url.searchParams.get("to") ?? "") - Date.parse(url.searchParams.get("from") ?? "")) / 86_400_000;
    expect(Math.round(days)).toBe(7);
  });
});
