import { expect, test, type Page } from "@playwright/test";

import { answerApi } from "./api";

/** Whether the page scrolls sideways, which no screen may at any size. */
async function scrollsSideways(page: Page): Promise<boolean> {
  return page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
}

test.describe("Explore (ADR 0058)", () => {
  test("says in Simple how many lines match, lists five, and opens one where it stands", async ({ page }) => {
    await answerApi(page, { look: "console", view: "simple" });
    await page.goto("/explore/logs?q=service%3Apayments-gateway&range=24h");

    await expect(page.getByRole("heading", { level: 1, name: "Explore" })).toBeVisible();
    await expect(page.getByText(/lines? match the query in the last 24 hours\./)).toBeVisible();

    const lines = page.getByRole("region", { name: "Lines" });
    await expect(lines.getByRole("row")).toHaveCount(6);
    await expect(page.getByRole("region", { name: "Events" })).toHaveCount(0);

    await lines.locator("tbody button").first().click();
    const line = page.getByRole("group", { name: "Line" });
    await expect(line).toContainText("Payment declined by PSP");
    await expect(line.getByRole("link", { name: "Its request →" })).toBeVisible();
    await expect(line.getByRole("link", { name: /^payments-gateway/ })).toBeVisible();

    await line.getByRole("button", { name: "Lines around it" }).click();
    await expect(page).toHaveURL(/around=/);

    const sideways = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(sideways).toBe(false);
  });

  test("counts every tab and keeps the query and the range when the tab switches", async ({ page }) => {
    await answerApi(page, { look: "console" });
    await page.goto("/explore/logs?q=service%3Apayments-gateway&range=7d");

    const tabs = page.getByRole("navigation", { name: "Explore" });
    await expect(tabs.getByRole("link", { name: /^Logs/ })).toHaveAttribute("aria-current", "page");
    await expect(tabs.getByRole("link", { name: /^Traces/ })).toContainText(/\d/);

    await tabs.getByRole("link", { name: /^Traces/ }).click();

    await expect(page).toHaveURL(/\/explore\/traces\?q=service%3Apayments-gateway&range=7d$/);
    await expect(page.getByRole("combobox", { name: "Query" })).toHaveValue("service:payments-gateway");
    await expect(page.getByRole("table", { name: "Traces" })).toBeVisible();
    await expect(page.getByText(/requests? match the query in the last 7 days\./)).toBeVisible();
  });

  test("greys a tab that cannot use a term, says why, and reads the rest once it is removed", async ({ page }) => {
    await answerApi(page, { look: "console" });
    await page.goto("/explore/logs?q=service%3Apayments-gateway+level%3E%3Derror");

    const traces = page.getByRole("navigation", { name: "Explore" }).getByRole("link", { name: /^Traces/ });
    await expect(traces).toContainText("cannot use the query");
    await expect(traces).toHaveAccessibleDescription(/Traces have no level/);

    await traces.click();

    const refused = page.getByRole("region", { name: "Traces cannot use the query" });
    await expect(refused).toContainText("level>=error");
    await expect(page.getByRole("table", { name: "Traces" })).toHaveCount(0);

    await refused.getByRole("button", { name: "Remove it" }).click();

    await expect(page).toHaveURL(/\/explore\/traces\?q=service%3Apayments-gateway$/);
    await expect(page.getByRole("table", { name: "Traces" })).toBeVisible();
  });

  test("keeps the metrics to the query's service, and greys them for an attribute", async ({ page }) => {
    await answerApi(page, { look: "console" });
    await page.goto("/explore/metrics?q=customer.id%3A88412");

    await expect(page.getByRole("region", { name: "Metrics cannot use the query" })).toContainText(
      "customer.id is not a metric label",
    );

    // The service is kept to exactly, on the server, not searched for as words.
    const overview = page.waitForRequest((request) => request.url().includes("/api/v1/metrics/overview?"));
    await page.goto("/explore/metrics?q=service%3Apayments-gateway");
    await expect(page.getByRole("region", { name: "Metrics", exact: true })).toBeVisible();
    const sent = new URL((await overview).url()).searchParams;
    expect(sent.get("service")).toBe("payments-gateway");
    expect(sent.has("search")).toBe(false);
  });

  test("keeps Traces short in Simple: five from the server, plain headings, and the way to every trace", async ({
    page,
  }) => {
    await answerApi(page, { look: "console", view: "simple" });
    const listed = page.waitForRequest((request) => new URL(request.url()).pathname === "/api/v1/traces");
    await page.goto("/explore/traces?q=service%3Apayments-gateway");

    expect(new URL((await listed).url()).searchParams.get("limit")).toBe("5");
    const table = page.getByRole("table", { name: "Traces" });
    await expect(table).toBeVisible();
    await expect(table.getByRole("button", { name: /^Filter/ })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Load more/ })).toHaveCount(0);

    await page.getByRole("button", { name: "Every trace →" }).click();
    await expect(table.getByRole("button", { name: "Filter duration" })).toBeVisible();
  });

  for (const tab of ["traces", "metrics"] as const) {
    test(`keeps a gap between the parts of ${tab}, as on their own pages`, async ({ page }) => {
      await answerApi(page, { look: "console", view: "advanced" });
      await page.goto(`/explore/${tab}`);
      const section = page.getByRole("region", { name: tab === "traces" ? "Traces" : "Metrics" }).first();
      await expect(section.locator(":scope > *").nth(1)).toBeVisible();

      // Each part of the section stands at least 8 px under the one above it.
      const gaps = await section.evaluate((root) => {
        const boxes = Array.from(root.children)
          .map((child) => child.getBoundingClientRect())
          .filter((box) => box.height > 0);

        return boxes.slice(0, -1).map((above, index) => (boxes[index + 1]?.top ?? above.bottom) - above.bottom);
      });
      expect(gaps.length).toBeGreaterThan(0);
      expect(Math.min(...gaps)).toBeGreaterThanOrEqual(8);
    });
  }

  test("leads the old addresses to their tabs, with their filters in the query", async ({ page }) => {
    await answerApi(page, { look: "console" });

    await page.goto("/logs?service=payments-gateway&severity=Error");
    await expect(page).toHaveURL(/\/explore\/logs\?q=service%3Apayments-gateway\+AND\+level%3E%3Derror$/);
    await expect(page.getByRole("combobox", { name: "Query" })).toHaveValue(
      "service:payments-gateway AND level>=error",
    );

    await page.goto("/traces?show=failed");
    await expect(page).toHaveURL(/\/explore\/traces\?show=failed$/);

    await page.goto("/metrics?tab=all&q=http");
    await expect(page).toHaveURL(/\/explore\/metrics\?tab=all&find=http$/);
  });

  test("offers names and values, colours the terms, and narrows a refused query, at every size (ADR 0060)", async ({
    page,
  }) => {
    for (const scheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await answerApi(page, { look: "console" });
      await page.goto("/explore/logs?range=24h");

      const box = page.getByRole("combobox", { name: "Query" });
      await box.fill("");
      await box.pressSequentially("Te");
      const names = page.getByRole("listbox", { name: "Properties" });
      await expect(names.getByRole("option", { name: /^Tenant/ })).toContainText("48,210 lines");
      await box.press("ArrowDown");
      await box.press("Enter");
      await expect(box).toHaveValue("Tenant:");

      await page.getByRole("listbox", { name: "Values of Tenant" }).getByRole("option", { name: "initech" }).click();
      await expect(box).toHaveValue("Tenant:initech ");
      await expect(page.getByTestId("query-colours").locator(".ex-q-value")).toHaveText("initech");
      expect(await scrollsSideways(page)).toBe(false);

      await box.fill("Elapsed>2000");
      await box.press("Enter");
      const refused = page.getByRole("alert", { name: "The query was refused" });
      await expect(refused).toContainText("1,440,000 records");
      await expect(refused).toContainText("Ask an Admin to index the property Elapsed");
      expect(await scrollsSideways(page)).toBe(false);

      await refused.getByRole("link", { name: "Narrow to the last 2 hours" }).click();
      await expect(page).toHaveURL(/from=.*&to=/);
      await expect(refused).toHaveCount(0);
      await expect(page.getByText(/lines? match the query/)).toBeVisible();
    }
  });
});
