import { expect, type Page, test } from "@playwright/test";

import { answerApi } from "./api";
import { deadMarks, scrollsSideways } from "./marks";

/** A screen with a chart: where it is, what opens the chart there, and the key that reaches a mark that leads. */
interface ChartScreen {
  name: string;
  look: "console" | "forecast";
  path: string;
  chart: RegExp;
  says: string;
  open?: (page: Page) => Promise<void>;
  key?: "Home" | "End";
  /** Only in Advanced: the screen's Simple view draws no chart. */
  advancedOnly?: boolean;
}

/**
 * The last screens that drew charts of their own now draw them with the instruments (ADR 0058): the Log Explorer's
 * histogram, Explore's log volume and trace durations, the metric browsers' charts, the Overview's charts, an issue's
 * errors over the range, a channel's 14 days, and a person's sign-in days. On
 * each, in Simple and Advanced and in light and dark, at every size: every mark leads somewhere, the keyboard reads the
 * values under the cursor with what a click opens, and nothing scrolls sideways.
 */
const screens: readonly ChartScreen[] = [
  {
    name: "forecast-logs",
    look: "forecast",
    path: "/explore/logs",
    chart: /^Records over time: use the arrow keys/,
    says: "Click to show only this slice",
  },
  {
    name: "explore-logs",
    look: "console",
    path: "/explore/logs",
    chart: /^Log volume by level: use the arrow keys/,
    says: "Click to show only this slice",
  },
  {
    name: "explore-traces",
    look: "console",
    path: "/explore/traces",
    chart: /^Trace durations/,
    says: "Click to open the trace",
  },
  {
    name: "explore-metrics",
    look: "console",
    path: "/explore/metrics?tab=all&metric=http.server.request.duration&show=p95&split=service.name",
    chart: /^http.server.request.duration p95: use the arrow keys/,
    says: "Click to zoom to this step",
  },
  {
    name: "forecast-metrics",
    look: "forecast",
    path: "/explore/metrics?tab=all&metric=http.server.request.duration&show=p95&split=service.name",
    chart: /^http.server.request.duration p95: use the arrow keys/,
    says: "Click to zoom to this step",
  },
  {
    name: "overview",
    look: "console",
    path: "/",
    chart: /^Request activity: use the arrow keys/,
    says: "Click to list the requests of this step",
    // The Simple Overview opens with its verdict and lists, without a chart (ADR 0081).
    advancedOnly: true,
  },
  {
    name: "console-issue",
    look: "console",
    path: "/issues/42",
    chart: /^Errors over the range: use the arrow keys/,
    says: "Click to read the errors of this part",
  },
  {
    name: "forecast-issue",
    look: "forecast",
    path: "/issues/42",
    chart: /^Errors over the range: use the arrow keys/,
    says: "Click to read the errors of this part",
  },
  {
    name: "notifications",
    look: "console",
    path: "/notifications",
    chart: /^14 days · 2 sent, 3 failed, per day: use the arrow keys/,
    says: "Click to list the alerts of that day",
  },
  {
    name: "sign-ins",
    look: "forecast",
    path: "/users",
    chart: /^Last 14 days: 2 signed in, 64 failed: use the arrow keys/,
    says: "Click to show its attempts in the list below",
    // Only days with attempts lead on; the last one has them.
    key: "End",
    open: async (page) => {
      await page.getByRole("button", { name: /Tom Okafor/ }).click();
      await page
        .getByRole("region", { name: "Tom Okafor" })
        .getByRole("tab", { name: /Sign-ins/ })
        .click();
    },
  },
];

test.describe("Charts on the instruments", () => {
  for (const screen of screens) {
    for (const view of ["simple", "advanced"] as const) {
      test(`${screen.name} in ${view}: every mark leads somewhere, in light and dark`, async ({ page }, testInfo) => {
        test.skip(screen.advancedOnly === true && view === "simple", "Its Simple view draws no chart.");
        await answerApi(page, { look: screen.look, view });

        for (const scheme of ["light", "dark"] as const) {
          await page.emulateMedia({ colorScheme: scheme });
          await page.goto(screen.path);
          await screen.open?.(page);

          const chart = page.getByRole("application", { name: screen.chart });
          await expect(chart).toBeVisible();
          expect(await deadMarks(page)).toEqual([]);
          expect(await scrollsSideways(page)).toBe(false);

          // The keyboard reaches the marks: the readout says the values and what a click opens.
          await page.mouse.move(0, 0);
          await chart.focus();
          await page.keyboard.press(screen.key ?? "Home");
          await expect(chart.getByRole("status")).toContainText(screen.says);
          await page.keyboard.press("Escape");

          await page.screenshot({
            path: testInfo.outputPath(`${screen.name}-${view}-${scheme}.png`),
            animations: "disabled",
            fullPage: true,
          });
        }
      });
    }
  }

  test("the Overview's ingestion bars lead to the logs of their step, and its legend to each signal", async ({
    page,
  }) => {
    await answerApi(page, { look: "console", view: "advanced" });
    await page.goto("/?range=24h");

    const ingestion = page.getByRole("region", { name: "Telemetry ingestion" });
    const bars = ingestion.getByRole("link", { name: /Click to read the logs of this step$/ });
    await expect(bars.first()).toBeVisible();
    expect(
      await ingestion.getByRole("link", { name: /^Spans .*Click to explore the traces$/ }).getAttribute("href"),
    ).toBe("/explore/traces?range=24h");

    await bars.last().click();
    await expect(page).toHaveURL(/\/explore\/logs\?from=[^&]+&to=[^&]+$/);
  });

  test("a metric's moment zooms the chart to its step, and a legend entry keeps it to its service", async ({
    page,
  }) => {
    await answerApi(page, { look: "console" });
    await page.goto("/explore/metrics?tab=all&metric=http.server.request.duration&show=p95&split=service.name");

    await page.getByRole("link", { name: /^checkout-web .*Click to show only it$/ }).click();
    await expect.poll(() => new URL(page.url()).searchParams.get("service")).toBe("checkout-web");
    expect(new URL(page.url()).searchParams.get("split")).toBeNull();

    await page.goBack();
    const chart = page.getByRole("application", { name: /^http.server.request.duration p95: use the arrow keys/ });
    await chart.focus();
    await page.keyboard.press("Home");
    await page.keyboard.press("Enter");
    await expect.poll(() => new URL(page.url()).searchParams.get("from")).not.toBeNull();
    expect(new URL(page.url()).searchParams.get("metric")).toBe("http.server.request.duration");
  });
});
