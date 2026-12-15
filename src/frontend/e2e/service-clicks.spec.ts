import { expect, test } from "@playwright/test";

import type { CatchRules, ClickActions } from "../src/api/types";
import { answerApi } from "./api";

/** Two actions of shop-web: one with enough clicks for a split, one with too few (ADR 0086). */
const actions: ClickActions = {
  actions: [
    {
      action: "Save order",
      route: "/orders/{id}",
      traces: 41,
      clicks: 412,
      enough: true,
      p50: { totalMs: 620, browserMs: 310, networkMs: 90, backendMs: 120, databaseMs: 100, otherMs: 0 },
      p95: { totalMs: 1710, browserMs: 870, networkMs: 210, backendMs: 330, databaseMs: 160, otherMs: 140 },
      slowestTraceId: "ffff0000ffff0000ffff0000ffff0000",
      slowestStart: "2026-12-15T10:00:00Z",
    },
    {
      action: "Export invoices",
      route: "/invoices",
      traces: 6,
      clicks: 6,
      enough: false,
      p50: null,
      p95: null,
      slowestTraceId: null,
      slowestStart: null,
    },
  ],
  traces: 47,
  maxTraces: 200,
  sampled: true,
  enoughFor: 20,
};

const rules: CatchRules = {
  rules: [
    {
      id: "3f1c0c6e-1111-4c1d-9a55-000000000001",
      action: "Save order",
      route: null,
      onlyMine: false,
      slowerThanMs: 800,
      failedOnly: false,
      maxTraces: 20,
      // A rule lasts a day at most; this one has 25 minutes left.
      endsAt: new Date(Date.now() + 25 * 60_000).toISOString(),
      caught: 7,
      active: true,
      createdByName: "Dana Admin",
      createdAt: "2026-12-15T09:00:00Z",
      stoppedAt: null,
      mine: true,
    },
  ],
  active: 1,
  maxActive: 10,
  browserApp: true,
};

for (const scheme of ["light", "dark"] as const) {
  test(`a browser app's Clicks area splits each action and lists its catch rules, in ${scheme}`, async ({
    page,
  }, testInfo) => {
    await answerApi(page, { look: "console", view: "advanced" });
    await page.route("**/api/v1/metrics/services/shop-web?*", (route) =>
      route.fulfill({ status: 404, json: { title: "No metrics" } }),
    );
    await page.route("**/api/v1/traces/actions?*", (route) => route.fulfill({ json: actions }));
    await page.route("**/api/v1/traces/catch-rules?*", (route) => route.fulfill({ json: rules }));
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto("/services/shop-web/clicks?environment=production");

    await expect(page.getByText("Save order").first()).toBeVisible();
    await expect(page.getByText(/not enough for a split yet/)).toBeVisible();
    await expect(page.getByText("Dana Admin", { exact: false }).first()).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath(`clicks-${scheme}.png`), fullPage: true });

    expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
  });
}
