import { expect, test, type Page } from "@playwright/test";

import { overview } from "../src/overview/testOverview";
import { serverOverview } from "../src/metrics/database/testServerOverview";
import { serviceMetrics } from "../src/metrics/testMetrics";
import { answerApi } from "./api";
import { onDesktop } from "./sizes";

/** Whether the page scrolls sideways. */
async function sideways(page: Page) {
  return page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
}

test.describe("Hide empty panels (VEY-160, ADR 0054)", () => {
  test("hides an empty Overview tile, says so, and Show all keeps the choice on the account", async ({
    page,
  }, testInfo) => {
    await page.addInitScript(() => localStorage.setItem("veyra.view", "advanced"));
    await answerApi(page, { look: "console" });
    // No job ran in the range: the Pipeline executions tile has nothing to show.
    await page.route("**/api/v1/overview?*", (route) => route.fulfill({ json: { ...overview, pipelines: [] } }));
    await page.goto("/");

    await expect(page.getByRole("region", { name: "Figures" })).toBeVisible();
    await expect(page.getByText("1 empty panel hidden")).toBeVisible();
    await expect(page.getByRole("region", { name: "Pipeline executions" })).toBeHidden();
    await expect(page.getByRole("region", { name: "SQL Server databases" })).toBeVisible();
    expect(await sideways(page)).toBe(false);
    await page.screenshot({ path: testInfo.outputPath("overview-hidden.png"), fullPage: true });

    const kept = page.waitForRequest(
      (request) => request.url().includes("/api/v1/account/panels") && request.method() === "PUT",
    );
    await page.getByRole("button", { name: "Show all panels" }).click();
    expect((await kept).postDataJSON()).toEqual({ showEmpty: true });

    await expect(page.getByRole("region", { name: "Pipeline executions" })).toBeVisible();
    await expect(page.getByText("No job ran in the time range.")).toBeVisible();
    await expect(page.getByText("1 empty panel hidden")).toBeHidden();
    await expect(page.getByRole("button", { name: "Show all panels" })).toHaveAttribute("aria-pressed", "true");

    // The account keeps it: the next visit shows every panel too.
    await page.reload();
    await expect(page.getByRole("region", { name: "Pipeline executions" })).toBeVisible();
  });

  test("shows the empty tiles while arranging the board", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === "phone", "A phone shows the board but does not arrange it.");
    await page.addInitScript(() => localStorage.setItem("veyra.view", "advanced"));
    await answerApi(page, { look: "console" });
    await page.route("**/api/v1/overview?*", (route) => route.fulfill({ json: { ...overview, pipelines: [] } }));
    await page.goto("/");

    await expect(page.getByRole("region", { name: "Pipeline executions" })).toBeHidden();
    await page.getByRole("button", { name: "Customize" }).click();

    await expect(page.getByRole("region", { name: "Pipeline executions" })).toBeVisible();
  });

  test("hides a service's empty panels and the line brings them back", async ({ page }, testInfo) => {
    await page.addInitScript(() => localStorage.setItem("veyra.view", "advanced"));
    await answerApi(page);
    await page.route("**/api/v1/metrics/services/*", (route) =>
      route.fulfill({ json: { ...serviceMetrics, latency: [], requests: [] } }),
    );
    await page.goto("/services/payments-gateway?environment=production");

    await expect(page.getByRole("heading", { level: 1, name: "payments-gateway" })).toBeVisible();
    await expect(page.getByRole("region", { name: "Latency", exact: true })).toBeHidden();
    await expect(page.getByRole("region", { name: "Requests", exact: true })).toBeHidden();
    const line = page.getByRole("status").filter({ hasText: /empty panels? hidden/ });
    await expect(line).toBeVisible();
    expect(await sideways(page)).toBe(false);
    await page.screenshot({ path: testInfo.outputPath("service-hidden.png"), fullPage: true });

    await line.getByRole("button", { name: "Show all" }).click();

    await expect(page.getByRole("region", { name: "Latency", exact: true })).toBeVisible();
    await expect(page.getByRole("region", { name: "Requests", exact: true })).toBeVisible();
  });

  test("hides a SQL Server's empty cards on its overview", async ({ page }, testInfo) => {
    await page.addInitScript(() => localStorage.setItem("veyra.view", "advanced"));
    await answerApi(page, { look: "console" });
    await page.route("**/api/v1/metrics/databases/*/*/overview*", (route) =>
      route.fulfill({ json: { ...serverOverview, waits: { ...serverOverview.waits, types: [] } } }),
    );
    await page.goto("/databases/microsoft.sql_server/sql-prod-01");

    await expect(page.getByRole("region", { name: /Backups/ })).toBeVisible();
    await expect(page.getByRole("region", { name: /Waits/ })).toBeHidden();
    await expect(page.getByText("1 empty panel hidden")).toBeVisible();
    // The cards left share the row: no gap where the hidden one stood.
    const row = page.getByRole("region", { name: /Storage/ }).locator("xpath=..");
    const rowBox = await row.boundingBox();
    const storage = await page.getByRole("region", { name: /Storage/ }).boundingBox();
    if (onDesktop(testInfo)) {
      expect((storage?.x ?? 0) + (storage?.width ?? 0)).toBeGreaterThan((rowBox?.x ?? 0) + (rowBox?.width ?? 0) - 2);
    }
    expect(await sideways(page)).toBe(false);
    await page.screenshot({ path: testInfo.outputPath("sqlserver-hidden.png"), fullPage: true });

    // The switch reads in the dark theme too: the pressed icon raised on its panel colour.
    await page.emulateMedia({ colorScheme: "dark" });
    await expect(page.getByRole("button", { name: "Hide empty panels" })).toHaveAttribute("aria-pressed", "true");
    await page.screenshot({ path: testInfo.outputPath("sqlserver-dark.png") });
  });
});
