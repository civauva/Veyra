import { expect, test, type Page } from "@playwright/test";

import { checkoutId } from "../src/traces/testTraces";
import { answerApi } from "./api";

/** Whether the page, or the screen's own scrolling area, is wider than the window. */
async function scrollsSideways(page: Page, selector: string): Promise<boolean> {
  return page.evaluate((area) => {
    const screen = document.querySelector(area);

    return (
      document.documentElement.scrollWidth > window.innerWidth ||
      (screen !== null && screen.scrollWidth > screen.clientWidth)
    );
  }, selector);
}

test.describe("Traces", () => {
  test("lists traces with the chart and opens one at every size", async ({ page }) => {
    await answerApi(page, { look: "forecast" });
    await page.goto("/explore/traces");

    await expect(page.getByRole("img", { name: /3 traces: 1 failed/ })).toBeVisible();
    const row = page.getByRole("row", { name: /POST \/api\/checkout/ });
    await expect(row).toContainText("psp-client: The PSP did not answer");
    expect(await scrollsSideways(page, ".traces-main")).toBe(false);

    await row.click();

    await expect(page.getByRole("heading", { level: 1, name: /POST \/api\/checkout/ })).toBeVisible();
    // The waterfall under the resting pointer shows its readout, a status of its own (ADR 0058).
    await expect(page.getByRole("status").filter({ hasText: "Part of this trace" })).toContainText(
      "Part of this trace has not arrived",
    );
    expect(await scrollsSideways(page, ".trace-main")).toBe(false);
  });

  test("narrows the list to a box drawn on the duration chart, keeping the range (ADR 0058)", async ({ page }) => {
    await answerApi(page, { look: "console", view: "advanced" });
    await page.goto("/explore/traces?range=1h");

    const plot = page.locator(".duration-chart .ins-plot");
    await expect(plot).toBeVisible();
    await plot.scrollIntoViewIfNeeded();
    const box = await plot.boundingBox();
    const listed = page.waitForRequest((request) => {
      const url = new URL(request.url());

      return url.pathname === "/api/v1/traces" && url.searchParams.has("maxDurationMs");
    });

    await page.mouse.move((box?.x ?? 0) + (box?.width ?? 0) * 0.3, (box?.y ?? 0) + (box?.height ?? 0) * 0.3);
    await page.mouse.down();
    await page.mouse.move((box?.x ?? 0) + (box?.width ?? 0) * 0.7, (box?.y ?? 0) + (box?.height ?? 0) * 0.7, {
      steps: 6,
    });
    await page.mouse.up();

    // The box is a pick: the address keeps the range, and the list alone asks for the box.
    await expect(page).toHaveURL(/[?&]box=/);
    expect(new URL(page.url()).searchParams.get("range")).toBe("1h");
    expect(new URL(page.url()).searchParams.has("from")).toBe(false);
    await listed;
    await expect(page.getByRole("button", { name: "Use as range" })).toBeVisible();

    await page.getByRole("button", { name: "Use as range" }).click();

    await expect(page).not.toHaveURL(/[?&]box=/);
    expect(new URL(page.url()).searchParams.has("from")).toBe(true);
    expect(new URL(page.url()).searchParams.has("range")).toBe(false);
  });

  test("shows the cause beside the waterfall, or as a sheet on phones", async ({ page }, testInfo) => {
    await answerApi(page, { look: "forecast" });
    await page.goto(`/traces/${checkoutId}?at=2026-11-09T12:00:00.000Z`);

    const panel = page.getByRole("complementary", { name: "POST /authorize" });

    if (testInfo.project.name === "phone") {
      // On phones the waterfall comes first; the span opens as a sheet when tapped.
      await expect(panel).toHaveCount(0);
      await page.getByRole("button", { name: "POST /authorize" }).click();
    }

    await expect(panel).toBeVisible();
    await expect(panel.getByText("System.TimeoutException")).toBeVisible();
    await expect(panel.getByText("Authorization failed: TimeoutException after 1500 ms")).toBeVisible();

    const box = await panel.boundingBox();
    const viewport = page.viewportSize();

    if (testInfo.project.name === "phone") {
      expect(Math.round((box?.y ?? 0) + (box?.height ?? 0))).toBe(viewport?.height);
    } else {
      expect(Math.round((box?.x ?? 0) + (box?.width ?? 0))).toBe(viewport?.width);
    }
  });

  test("asks the server for the trace's records oldest first", async ({ page }) => {
    // The server orders the records (VEY-68), so the order must reach it.
    await answerApi(page, { look: "forecast" });
    const oldest = page.waitForRequest((request) => {
      const url = new URL(request.url());

      return (
        url.pathname === "/api/v1/logs" &&
        url.searchParams.get("traceId") === checkoutId &&
        url.searchParams.get("order") === "oldest"
      );
    });

    await page.goto(`/traces/${checkoutId}`);
    await oldest;
  });

  test("asks the server for the failed spans and for the chosen span's records", async ({ page }, testInfo) => {
    // The server filters the spans and the records (VEY-67), so each choice must reach it.
    await answerApi(page, { look: "forecast" });
    const asked = (path: string, name: string, value: string) =>
      page.waitForRequest((request) => {
        const url = new URL(request.url());

        return url.pathname === path && url.searchParams.get(name) === value;
      });
    // Beside the waterfall the trace opens on its cause, so that span's records are asked for at once; on a phone the
    // span opens when tapped.
    const spanLogs = asked("/api/v1/logs", "spanId", "0000000000000003");
    await page.goto(`/traces/${checkoutId}`);

    if (testInfo.project.name === "phone") {
      await page.getByRole("button", { name: "POST /authorize" }).click();
    }

    await spanLogs;

    // A phone has no room for the waterfall's toggles.
    if (testInfo.project.name === "phone") {
      return;
    }

    // On a tablet the span lies over the toggles; it is closed to reach them.
    if (testInfo.project.name === "tablet") {
      await page.getByRole("button", { name: "Close the span" }).click();
    }

    const errors = asked(`/api/v1/traces/${checkoutId}`, "errorsOnly", "true");
    await page.getByRole("button", { name: "Errors only" }).click();
    await errors;
    await expect(page.getByRole("button", { name: /SELECT payments.customer/ })).toHaveCount(0);
  });

  test("goes from a log record to its trace", async ({ page }) => {
    await answerApi(page, { look: "forecast" });
    await page.goto("/explore/logs");

    await page
      .getByRole("button", { name: /Payment declined by PSP/ })
      .first()
      .click();
    await expect(page.getByRole("link", { name: "Open trace" })).toHaveAttribute(
      "href",
      /\/traces\/5b8efff798038103d269b633813fc60c\?at=/,
    );
  });

  test("names an N+1 on a trace, marks its spans, and goes to the first run (VEY-99)", async ({ page }) => {
    await answerApi(page, { look: "console" });
    await page.goto(`/traces/${checkoutId}`);

    // The card says what the N+1 costs and how to fix it, and its runs are one folded row (VEY-166).
    const card = page.getByRole("region", { name: "N+1 queries" });
    await expect(card).toContainText("The same query ran 12 times in one request");
    await expect(card).toContainText("POST /payments");
    await expect(page.getByRole("list", { name: "Spans" })).toContainText("×12 · N+1");

    await card.getByRole("button", { name: "Show the first run" }).click();
    await expect(page.getByRole("button", { name: /^SELECT payments.customer/, pressed: true })).toBeVisible();
  });

  test("shows where a service's requests spend their time in the Advanced view (VEY-99)", async ({ page }) => {
    await answerApi(page, { look: "console" });
    // What each route called is in the service's Routes area (ADR 0058).
    await page.goto("/services/payments-gateway/routes?environment=production");

    const panel = page.getByRole("region", { name: "Where requests spend their time" });
    const route = panel.getByRole("article", { name: "POST /checkout/confirm" });
    await expect(route.getByRole("row", { name: /SELECT payments.customer/ })).toContainText("N+1");
    await expect(route.getByRole("table", { name: "Other hosts" })).toContainText("psp.example.com");
    await expect(route.getByRole("link", { name: "POST /checkout/confirm" })).toHaveAttribute(
      "href",
      // The route's own page (ADR 0058).
      /^\/services\/payments-gateway\/routes\/POST%20%2Fcheckout%2Fconfirm\?/,
    );

    // The stored finding says since when it runs (ADR 0039).
    const findings = page.getByRole("region", { name: "N+1 findings" });
    await expect(findings.getByRole("row", { name: /POST \/checkout\/confirm/ })).toContainText("Still found");
    await expect(findings.getByRole("row", { name: /POST \/checkout\/confirm/ })).toContainText("14 · latest 12");
  });

  test("names a service's N+1 and how to fix it in the Simple view (VEY-99)", async ({ page }) => {
    await answerApi(page, { look: "console", view: "simple" });
    await page.goto("/services/payments-gateway?environment=production");

    await expect(page.getByRole("status").filter({ hasText: "N+1" })).toContainText(
      "one request ran SELECT payments.customer 12 times. Found since",
    );
    await expect(page.getByRole("region", { name: "Where requests spend their time" })).toHaveCount(0);
  });
});
