import { expect, test } from "@playwright/test";

import { permissionsMissingJobSteps } from "../src/metrics/database/testDatabase";
import { answerApi } from "./api";

const server = "/databases/microsoft.sql_server/sql-prod-01";

test.describe("Console SQL Server (VEY-75)", () => {
  test("advises what to tune first, and leads to a statement's advice, in both views and themes (ADR 0044)", async ({
    page,
  }, testInfo) => {
    for (const [view, scheme] of [
      ["simple", "light"],
      ["advanced", "dark"],
    ] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await answerApi(page, { look: "console", view });
      await page.goto(`${server}?tab=queries`);

      const first = page.getByRole("region", { name: "What to do first" });
      const fixes = first.getByRole("list", { name: "Fixes, the most helpful first" });
      await expect(fixes).toContainText("Extend IX_Sales_Month on dbo.Sales");
      await expect(fixes).toContainText("Saves at most 50% of the server's statement time");
      const sideways = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
      expect(sideways).toBe(false);
      await page.screenshot({ path: testInfo.outputPath(`tuning-${view}-${scheme}.png`), fullPage: true });

      await fixes.getByRole("link", { name: "Monthly sales by region ›" }).click();
      const fix = page.getByRole("region", { name: "How to fix it" });
      await expect(fix).toContainText("Lookups on dbo.Sales: about 12,000 rows fetched one by one");
      await expect(fix.getByRole("button", { name: /Copy the script: Lookups on dbo.Sales/ })).toBeVisible();
      await page.screenshot({ path: testInfo.outputPath(`advice-${view}-${scheme}.png`), fullPage: true });
    }
  });

  test("says on a tab what the login cannot read, with the grant, instead of saying all is well (VEY-58)", async ({
    page,
  }) => {
    await answerApi(page, { look: "console", view: "simple" });
    await page.route("**/api/v1/metrics/databases/*/*/permissions", (route) =>
      route.fulfill({ json: permissionsMissingJobSteps }),
    );
    await page.goto(`${server}?tab=jobs`);

    const notice = page.getByRole("list", { name: "What Veyra cannot read" });
    await expect(notice).toContainText("Veyra cannot read the steps of each job run on sql-prod-01");
    await expect(notice).toContainText("GRANT SELECT ON dbo.sysjobsteps TO [veyra_monitor];");
    await expect(page.getByText("Every job ran when it should")).toHaveCount(0);
    const sideways = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(sideways).toBe(false);

    await page.goto(`${server}?tab=live`);
    await expect(page.getByRole("heading", { level: 1, name: /sql-prod-01/ })).toBeVisible();
    await expect(notice).toBeHidden();
  });

  test("shows the machine, the figures, and every panel of the overview, without scrolling sideways", async ({
    page,
  }) => {
    await answerApi(page, { look: "console" });
    await page.goto(server);

    await expect(page.getByRole("heading", { level: 1, name: /sql-prod-01/ })).toBeVisible();
    await expect(page.getByText("Windows Server 2022 (21H2)")).toBeVisible();
    await expect(page.getByText("16 vCPU · 64 GB RAM")).toBeVisible();

    const figures = page.getByRole("region", { name: "Figures" });
    for (const figure of ["Instance CPU", "SQL memory", "Active sessions", "Blocked sessions", "Database size"]) {
      await expect(figures).toContainText(figure);
    }
    await expect(figures).toContainText("1,842");

    for (const panel of [
      "Performance – CPU, memory & waits",
      "Core counters",
      "Waits – Where the time goes",
      "Backups – History & status",
      "Blocking – Sessions & locks",
      "Storage – Size & growth",
      "Database inventory",
      "Alerts and coverage",
    ]) {
      await expect(page.getByRole("region", { name: panel, exact: true })).toBeVisible();
    }

    await expect(page.getByRole("region", { name: "Core counters" })).toContainText("Compilations / s");
    await expect(page.getByRole("region", { name: "Alerts and coverage" })).toContainText(
      "the login needs SQLAgentReaderRole in msdb",
    );

    const sideways = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(sideways).toBe(false);
  });

  test("asks for the overview and the backups in the top bar's range", async ({ page }) => {
    await answerApi(page, { look: "console" });
    const overview = page.waitForRequest((request) => request.url().includes("/sql-prod-01/overview?"));
    const backups = page.waitForRequest((request) => request.url().includes("/sql-prod-01/backups?"));
    await page.goto(`${server}?range=7d`);

    expect(new URL((await overview).url()).searchParams.get("range")).toBe("7d");
    expect(new URL((await backups).url()).searchParams.get("range")).toBe("7d");
  });

  test("opens the blocking chains with the head blocker's tree and statement", async ({ page }) => {
    await answerApi(page, { look: "console" });
    await page.goto(`${server}?tab=blocking`);

    const chains = page.getByRole("region", { name: "Active blocking sessions" });
    await expect(chains).toContainText("LCK_M_X");
    await expect(page.getByRole("region", { name: "Session 64" })).toContainText("UPDATE dbo.Orders");

    // The chosen head blocker is in the address, so Back and a shared link open the same tree (ADR 0058).
    await chains.getByRole("link", { name: "115" }).click();
    await expect(page).toHaveURL(/sql-prod-01\/blocking\?.*chain=115/);
    await expect(page.getByRole("region", { name: "Session 115" })).toContainText("DELETE FROM dbo.OrderItems");

    // The waits have their own area now; Blocking leads there.
    await expect(page.getByRole("region", { name: /^Waits/ })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Total wait time" })).toHaveAttribute("href", /sql-prod-01\/waits/);
  });

  test("shows backup freshness against the policy, the last 7 days, and the history", async ({ page }) => {
    await answerApi(page, { look: "console" });
    await page.goto(`${server}?tab=backups`);

    const freshness = page.getByRole("region", { name: "Backup freshness" });
    await expect(freshness).toContainText("ReportingDB");
    await expect(freshness).toContainText("Overdue");
    await expect(freshness).toContainText("Full backup within 26 h");
    const days = page.getByRole("region", { name: "The last 7 days" });
    await expect(days).toContainText("L·96");
    await expect(page.getByRole("region", { name: "Backup history" })).toContainText("SalesDB");

    // A day lists its backups below, read for that day; the chip clears it and the range never changes (ADR 0058).
    await days
      .getByRole("link", { name: /^\d{4}-\d{2}-\d{2}: / })
      .first()
      .click();
    await expect(page).toHaveURL(/sql-prod-01\/backups\?.*day=\d{4}-\d{2}-\d{2}/);
    const history = page.getByRole("region", { name: /^Backups · / });
    await expect(history).toBeVisible();
    await history.getByRole("button", { name: /^Clear the pick/ }).click();
    await expect(page).not.toHaveURL(/day=/);
    await expect(page.getByRole("region", { name: "Backup history" })).toBeVisible();
  });

  test("shows storage growth and volume capacity", async ({ page }) => {
    await answerApi(page, { look: "console" });
    await page.goto(`${server}?tab=storage`);

    await expect(page.getByRole("region", { name: "Figures" })).toContainText("Growth, 30 days");
    const volumes = page.getByRole("region", { name: "Volume capacity" });
    await expect(volumes).toContainText("D:");
    await expect(volumes).toContainText("11% free");
    // A volume running out leads to what it means and how to fix it; a database to its details below.
    await expect(volumes.getByRole("link", { name: /^D:: 89% used/ })).toHaveAttribute(
      "href",
      /db-volume-space.*#fix$/,
    );
    await expect(
      page.getByRole("region", { name: "Largest databases" }).getByRole("link", { name: "SalesDB" }),
    ).toHaveAttribute("href", /sql-prod-01\/storage(\?.*)?#database-detail-SalesDB$/);
  });

  test("leads from the overview's bars, days, and rows to what they stand for (ADR 0058)", async ({ page }) => {
    await answerApi(page, { look: "console" });
    await page.goto(`${server}?range=7d`);

    // A wait type opens the Waits area with that type picked over the overview's window.
    const waits = page.getByRole("region", { name: "Waits – Where the time goes", exact: true });
    await expect(waits.getByRole("link", { name: /^LCK_M_X: / })).toHaveAttribute(
      "href",
      /sql-prod-01\/waits\?cells=.*LCK_M_X.*range=7d/,
    );
    await expect(waits.getByRole("link", { name: "Waits →" })).toHaveAttribute("href", /sql-prod-01\/waits\?range=7d/);

    // A day of the backups opens that day's backups in the Backups area.
    const backups = page.getByRole("region", { name: "Backups – History & status", exact: true });
    await backups
      .getByRole("link", { name: /^\d{4}-\d{2}-\d{2}: / })
      .last()
      .click();
    await expect(page).toHaveURL(/sql-prod-01\/backups\?day=\d{4}-\d{2}-\d{2}&range=7d/);
    await expect(page.getByRole("region", { name: /^Backups · / })).toBeVisible();
  });

  test("opens a figure's tab from anywhere on its tile (VEY-82)", async ({ page }) => {
    await answerApi(page, { look: "console" });
    await page.goto(server);
    const figures = page.getByRole("region", { name: "Figures" });

    await figures
      .locator(".cn-figure", { hasText: "Blocked sessions" })
      .locator(".cn-figure-value")
      .click({ force: true });
    await expect(page).toHaveURL(/sql-prod-01\/blocking/);
  });
});
