import { expect, test } from "@playwright/test";

import type { ClickActions, TimeLayer, Trace } from "../src/api/types";
import { checkoutId, checkoutTrace, orderSpans } from "../src/traces/testTraces";
import { answerApi } from "./api";

/** The layers the checkout's spans are put in, in turn, to stand for a click. */
const layers: TimeLayer[] = ["browser", "network", "backend", "database", "other"];

/** The checkout trace as a click of "Save order": its split, and each span in a layer (ADR 0086). */
const clicked: Trace = {
  ...checkoutTrace,
  spans: checkoutTrace.spans.map((span, index) => ({ ...span, status: "Ok", layer: layers[index % layers.length] })),
  summary: {
    ...checkoutTrace.summary,
    failed: 0,
    cause: null,
    split: {
      totalMs: 1840,
      browserMs: 930,
      browserBeforeMs: 120,
      browserAfterMs: 810,
      networkMs: 210,
      network: { dnsMs: 0, connectMs: 40, tlsMs: 40 },
      backendMs: 380,
      databaseMs: 190,
      otherMs: 130,
      startsAt: "click",
      action: "Save order",
      statements: 3,
      otherTargets: ["payments-api"],
    },
  },
};

const share = { totalMs: 620, browserMs: 310, networkMs: 90, backendMs: 120, databaseMs: 150, otherMs: 0 };

const actions: ClickActions = {
  actions: [
    {
      action: "Save order",
      route: "/orders/{id}",
      traces: 41,
      clicks: 412,
      enough: true,
      p50: share,
      p95: { totalMs: 1710, browserMs: 870, networkMs: 210, backendMs: 330, databaseMs: 160, otherMs: 140 },
      slowestTraceId: "ffff0000ffff0000ffff0000ffff0000",
      slowestStart: "2026-12-15T10:00:00Z",
    },
  ],
  traces: 41,
  maxTraces: 200,
  sampled: true,
  enoughFor: 20,
};

for (const scheme of ["light", "dark"] as const) {
  test(`a click's trace says where its time went, in ${scheme}`, async ({ page }, testInfo) => {
    await answerApi(page);
    await page.route(
      (url) => url.pathname === `/api/v1/traces/${checkoutId}`,
      (route) => route.fulfill({ json: clicked }),
    );
    await page.route("**/api/v1/traces/actions?*", (route) => route.fulfill({ json: actions }));
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto(`/traces/${checkoutId}`);

    const card = page.getByRole("region", { name: "Where the time went" });
    await expect(card.getByText("browser", { exact: true })).toBeVisible();
    await expect(card.getByRole("button", { name: /^Browser, drawing the answer: 810 ms, 44%/ })).toBeVisible();
    await expect(card.getByRole("button", { name: /^Database: 190 ms, 10%/ })).toBeVisible();
    await expect(page.getByText("Coloured by layer:")).toBeVisible();
    await card.screenshot({ path: testInfo.outputPath(`split-${scheme}.png`) });
    await page.screenshot({ path: testInfo.outputPath(`trace-${scheme}.png`), fullPage: true });

    // The bar and the click's step fit every size without a sideways scroll.
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth > window.innerWidth ||
          [...document.querySelectorAll(".ts-card, .ts-bar, .ds, .ds-row")].some(
            (box) => box.scrollWidth > box.clientWidth + 1,
          ),
      ),
    ).toBe(false);

    // A part of the bar goes into its layer, kept in the address.
    await card.getByRole("button", { name: /^Database: 190 ms/ }).click();
    await expect(card.getByRole("region", { name: "Database" })).toBeVisible();
    await expect(page).toHaveURL(/drill=database/);
    await card.screenshot({ path: testInfo.outputPath(`split-database-${scheme}.png`) });

    await card.getByRole("button", { name: /^Network and path: / }).click();
    await expect(card.getByRole("region", { name: "Network and path" })).toContainText("TLS handshake");
    await card.screenshot({ path: testInfo.outputPath(`split-network-${scheme}.png`) });
  });
}

/** The "Save order" click reaching POST /api/orders: the browser's click and call, then the order request's calls. */
const base = checkoutTrace.spans[0];
const orderStart = new Date(Date.UTC(2026, 11, 15, 10)).toISOString();
const ordered: Trace = {
  ...clicked,
  summary: { ...clicked.summary, start: orderStart },
  spans: base
    ? [
        {
          ...base,
          spanId: "k",
          parentSpanId: null,
          name: "click Save order",
          service: "shop-web",
          start: orderStart,
          layer: "browser",
        },
        {
          ...base,
          spanId: "n",
          parentSpanId: "k",
          name: "POST /api/orders",
          kind: "Client",
          service: "shop-web",
          start: orderStart,
          durationMs: 910,
          layer: "network",
        },
        ...orderSpans.map((span) => ({
          ...base,
          ...span,
          status: "Ok" as const,
          parentSpanId: span.spanId === "a" ? "n" : span.parentSpanId,
          depth: span.depth + 2,
        })),
      ]
    : [],
};

for (const view of ["simple", "advanced"] as const) {
  for (const scheme of ["light", "dark"] as const) {
    test(`drilling into a click step by step, in ${view} and ${scheme}`, async ({ page }, testInfo) => {
      await answerApi(page, { look: "console", view });
      await page.route(
        (url) => url.pathname === `/api/v1/traces/${checkoutId}`,
        (route) => route.fulfill({ json: ordered }),
      );
      await page.route("**/api/v1/traces/actions?*", (route) => route.fulfill({ json: actions }));
      await page.emulateMedia({ colorScheme: scheme });
      // Tall enough that every step is in the picture.
      await page.setViewportSize({ width: page.viewportSize()?.width ?? 1440, height: 2000 });
      await page.goto(`/traces/${checkoutId}?drill=backend`);

      const card = page.getByRole("region", { name: "Where the time went" });
      const row = (name: string) => card.getByRole("button", { name: new RegExp(`^${name}, `) });

      await row("POST /api/orders").click();
      await expect(card).toContainText("inventory-api took the most: 220 ms, 31%.");
      await row("orders-db").click();
      await row("INSERT order_lines").click();
      await expect(page).toHaveURL(/drill=backend%2Fa%2Fdatabase%253Aorders-db%2Fe/);

      const details = card.getByRole("region", { name: "INSERT order_lines" });
      await expect(details).toContainText("orders-db on sql-prod-01");
      await expect(details.getByText("status", { exact: true })).toBeVisible({ visible: view === "advanced" });

      // Nothing overlaps or scrolls sideways, and every arrow's tip touches the border of the step it points to.
      const drawn = await page.evaluate(() => {
        const columns = document.querySelector(".ds-cols");
        const parts = columns ? [...columns.querySelectorAll(":scope > .ds-col, :scope > .ds-rail")] : [];
        const origin = columns?.getBoundingClientRect();
        const tips = [...document.querySelectorAll(".ds-arrow path")].map((path) =>
          Number((path.getAttribute("d") ?? "").slice(1).split(" ")[0]),
        );

        return {
          wide: [
            ...(document.documentElement.scrollWidth > window.innerWidth ? ["the page"] : []),
            ...[...document.querySelectorAll(".ds, .ds-col, .ds-row, .ds-one, .ds-sheet")]
              .filter((box) => box.scrollWidth > box.clientWidth + 1)
              .map((box) => `${box.className} ${box.scrollWidth}>${box.clientWidth}`),
          ],
          tips: tips.map((tip, index) => {
            const next = parts[index + 1]?.getBoundingClientRect();

            return next && origin ? Math.abs(next.left - origin.left - tip) : null;
          }),
          arrows: tips.length,
          parts: parts.length,
          phone: document.querySelector(".ds-one") !== null,
        };
      });
      expect(drawn.wide).toEqual([]);
      for (const gap of drawn.tips) {
        expect(gap).not.toBeNull();
        expect(gap ?? 99).toBeLessThan(1.5);
      }
      if (drawn.phone) {
        await expect(card.getByRole("navigation", { name: "The steps you passed" })).toContainText("POST /api/orders");
      } else {
        expect(drawn.arrows).toBe(drawn.parts - 1);
      }
      await card.screenshot({ path: testInfo.outputPath(`steps-${view}-${scheme}.png`) });

      // Show on the waterfall picks the span; Back walks the drill back one step.
      await details.getByRole("button", { name: "Show on the waterfall" }).click();
      await expect(page).toHaveURL(/span=e/);
      await page.goBack();
      await expect(card.getByRole("region", { name: "INSERT order_lines" })).toHaveCount(0);
      await expect(card.getByRole("region", { name: "orders-db" })).toBeVisible();
    });
  }
}

/** A request the API served, its statements named as stored procedures are: long, without a space to break at. */
const longNames: Trace = {
  ...checkoutTrace,
  spans: checkoutTrace.spans.map((span, index) => {
    const layer = (["network", "backend", "database", "database", "backend"] as const)[index % 5];

    return {
      ...span,
      status: "Ok",
      layer,
      name:
        layer === "database" ? `EXEC_dbo.usp_GetCustomerOrdersWithLinesAndPaymentsForThePeriod_${index}` : span.name,
    };
  }),
  summary: {
    ...checkoutTrace.summary,
    failed: 0,
    cause: null,
    split: {
      totalMs: 646,
      browserMs: 0,
      browserBeforeMs: 0,
      browserAfterMs: 0,
      networkMs: 168,
      network: null,
      backendMs: 195,
      databaseMs: 282,
      otherMs: 0,
      startsAt: "fetch",
      action: null,
      statements: 2,
      otherTargets: [],
    },
  },
};

test("long names without a space wrap inside their step, and every step stays in the card", async ({
  page,
}, testInfo) => {
  await answerApi(page, { look: "console", view: "advanced" });
  await page.route(
    (url) => url.pathname === `/api/v1/traces/${checkoutId}`,
    (route) => route.fulfill({ json: longNames }),
  );
  await page.goto(`/traces/${checkoutId}?drill=database`);

  const card = page.getByRole("region", { name: "Where the time went" });
  await card.getByRole("button", { name: /^database, / }).click();
  await expect(card).toContainText("took the most");

  const overflowing = async () =>
    page.evaluate(() =>
      [...document.querySelectorAll(".ts-card, .ts-bar, .ds, .ds-cols, .ds-col, .ds-one, .ds-sheet")]
        .filter((box) => box.scrollWidth > box.clientWidth + 1)
        .map((box) => `${box.className} ${box.scrollWidth}>${box.clientWidth}`),
    );
  expect(await overflowing()).toEqual([]);

  // The statement's details, with its long name, fit too.
  await card.getByRole("button", { name: /^EXEC_dbo\.usp_\w+_3, / }).click();
  await expect(card.getByText("Show on the waterfall")).toBeVisible();
  expect(await overflowing()).toEqual([]);
  await card.screenshot({ path: testInfo.outputPath("long-names.png") });
});
