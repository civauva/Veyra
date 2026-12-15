import { expect, test } from "@playwright/test";

import { answerApi } from "./api";

const server = "/databases/microsoft.sql_server/sql-prod-01";

test.describe("The Assistant (ADR 0070)", () => {
  test("guides through a SQL Server: its page in small, its parts, the walk, and closes with Esc", async ({
    page,
  }, testInfo) => {
    for (const [view, scheme] of [
      ["simple", "light"],
      ["advanced", "dark"],
    ] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await answerApi(page, { look: "console", view });
      await page.goto(server);
      await expect(page.getByRole("heading", { level: 1, name: /sql-prod-01/ })).toBeVisible();

      const icon = page.getByRole("button", { name: "Assistant", exact: true });
      await icon.click();

      const panel = page.getByRole("complementary", { name: "Assistant" });
      await expect(panel.getByRole("heading", { level: 2, name: "SQL Server" })).toBeVisible();
      await expect(panel).toContainText("Is sql-prod-01 coping, and is its data safe?");
      await expect(panel.getByRole("region", { name: "Right now" })).toBeVisible();

      // Beside the page, the header's line runs on from the top bar's: one line across the window.
      if ((page.viewportSize()?.width ?? 0) >= 768) {
        const lines = await page.evaluate(() =>
          ["[data-shell-bar]", ".as-head"].map((one) => document.querySelector(one)?.getBoundingClientRect().bottom),
        );
        expect(lines[1]).toBe(lines[0]);
      }

      // The page in small, with every part the page shows drawn on it.
      const drawn = panel.locator("[data-assistant-map] [data-part]");
      await expect(drawn.first()).toBeVisible();
      // What needs you is a part too, as sql-prod-01 has open alerts (VEY-242).
      expect(await drawn.count()).toBe(5);

      // Pointing at a part in the list outlines it on the page, in its number.
      await panel.getByRole("button", { name: /Health figures/ }).hover();
      await expect(page.locator('[data-assistant-part="figures"]')).toHaveClass(/as-lit/);
      await expect(page.locator('[data-assistant-part="figures"]')).toHaveAttribute("data-assistant-number", "4");

      await page.screenshot({ path: testInfo.outputPath(`assistant-${view}-${scheme}.png`) });

      await panel.getByRole("button", { name: "Walk me through it" }).click();
      const walk = page.getByRole("region", { name: "Walk-through" });
      await expect(walk).toContainText("1 of 5");
      await expect(page.locator('[data-assistant-part="state"]')).toHaveClass(/as-lit/);

      const sideways = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
      expect(sideways).toBe(false);
      await page.screenshot({ path: testInfo.outputPath(`assistant-walk-${view}-${scheme}.png`) });

      await walk.getByRole("button", { name: /Next/ }).focus();
      await page.keyboard.press("Escape");
      await expect(panel).toBeHidden();
      await expect(icon).toBeFocused();
      await expect(page.locator(".as-lit")).toHaveCount(0);
    }
  });

  test("opens with the key A and stays open on the next page until closed", async ({ page }) => {
    await answerApi(page, { look: "console" });
    await page.goto(server);
    await expect(page.getByRole("heading", { level: 1, name: /sql-prod-01/ })).toBeVisible();

    await page.keyboard.press("a");
    const panel = page.getByRole("complementary", { name: "Assistant" });
    await expect(panel).toBeVisible();

    await page.goto("/");
    await expect(panel.getByRole("heading", { level: 2, name: "Overview" })).toBeVisible();
  });
});

test.describe("The Assistant on more pages (ADR 0070)", () => {
  // Each page with an entry: its address, its name in the header, and whether it reads a Right now line.
  for (const [name, path, title, now] of [
    ["the Overview", "/", "Overview", true],
    ["a service", "/services/payments-gateway?environment=production", "Service", true],
    ["a host", "/hosts/web-01", "Host", true],
    ["Alerts", "/alerts", "Alerts", true],
    ["Incidents", "/incidents", "Incidents", true],
    ["an incident", "/incidents/inc-42", "Incident", true],
    ["Issues", "/issues", "Issues", true],
    ["an issue", "/issues/42", "Issue", false],
    ["Advice", "/advice", "Advice", false],
    ["an alert", "/alerts/0193a2b4-5c6d-7e8f-9a0b-1c2d3e4f5a6b", "Alert", true],
    ["a rule", "/alerts/rules/error-rate", "Rule", true],
    ["a log rule", "/alerts/log-rules/0b6a2c1e-8f1d-4c3a-9a77-2d5d7f8e9a10", "Log rule", false],
    ["Logs", "/explore/logs", "Logs", true],
    ["Traces", "/explore/traces", "Traces", true],
    ["a trace", "/traces/4bf92f3577b34da6a3ce929d0e0e4736", "Trace", true],
    ["Metrics", "/explore/metrics", "Metrics", false],
    ["a statement", "/databases/microsoft.sql_server/sql-prod-01/queries/0x7A3C91D2E4F05B68", "Statement", true],
    ["a route", "/services/checkout/routes/POST%20%2Forders?environment=production", "Route", false],
    // In Advanced, as these tests open, the Inventory lists everything, so it has no line of its own to judge.
    ["the Inventory", "/inventory", "Inventory", false],
    ["Services", "/services", "Services", true],
    ["Hosts", "/hosts", "Hosts", true],
    ["Containers", "/containers", "Containers", true],
    ["Databases", "/databases", "Databases", true],
    ["Jobs", "/jobs", "Jobs & pipelines", true],
    ["a job", "/jobs/job-customersync", "Job", true],
    ["a container", "/containers/web-01/shop-worker", "Container", true],
    ["Uptime checks", "/checks", "Uptime checks", true],
    ["an uptime check", "/checks/0195a000-0000-7000-8000-000000000001", "Uptime check", true],
    ["Integrations", "/integrations", "Integrations", true],
    ["Add a SQL Server", "/integrations/sqlserver/new", "Add a SQL Server", false],
    ["an integration", "/integrations/sqlserver/s1", "Integration", true],
    ["Ingestion keys", "/keys", "Ingestion keys", false],
    ["Users & teams", "/users", "Users & teams", false],
    ["a team", "/users/teams/team-payments", "Team", false],
    ["a person", "/users/people/marco", "Person", false],
    ["the audit trail", "/audit", "Audit trail", true],
    ["Notifications", "/notifications", "Notifications", true],
    ["Settings", "/settings", "Settings", false],
    ["the account", "/account", "Your account", false],
  ] as const) {
    test(`explains ${name} and walks through the parts it shows`, async ({ page }) => {
      await answerApi(page, { look: "console" });
      await page.goto(path);

      await page.getByRole("button", { name: "Assistant", exact: true }).click();
      const panel = page.getByRole("complementary", { name: "Assistant" });
      await expect(panel.getByRole("heading", { name: title, exact: true })).toBeVisible();
      await expect(panel.getByRole("region", { name: "Right now" })).toHaveCount(now ? 1 : 0);
      // Everything the panel reads arrives; a page about no thing reads nothing and waits on nothing (VEY-221).
      await expect(panel).not.toContainText("Reading…");

      await panel.getByRole("button", { name: "Walk me through it" }).click();
      const walk = page.getByRole("region", { name: "Walk-through" });
      await expect(walk).toBeVisible();

      // Every part on the page has its step, to the last one.
      for (let step = 0; step < 8 && (await walk.getByRole("button", { name: /Next/ }).count()) > 0; step += 1) {
        await walk.getByRole("button", { name: /Next/ }).click();
        await expect(walk).toBeVisible();
      }
      await expect(walk.getByRole("button", { name: "Done" })).toBeVisible();

      const sideways = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
      expect(sideways).toBe(false);
    });
  }
});
