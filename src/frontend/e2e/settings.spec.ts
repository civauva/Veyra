import { expect, test, type Page } from "@playwright/test";

import { answerApi } from "./api";

/** Whether the page is wider than the window, the usual sign of a layout that breaks on small screens. */
async function scrollsSideways(page: Page): Promise<boolean> {
  return page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
}

test.describe("Settings", () => {
  test("asks the server for the counts of servers and agents in the section list", async ({ page }) => {
    // The server counts them (VEY-68), so the screen reads no lists only to count them.
    await answerApi(page, { look: "forecast" });
    const summary = page.waitForRequest((request) => new URL(request.url()).pathname === "/api/v1/agents/summary");

    // A phone opens on the list of sections, a wider screen beside the section.
    await page.goto("/settings");
    await summary;
    await expect(page.getByRole("link", { name: /Agents/ }).first()).toContainText("1 of 1 online");
  });

  test("lists the code sources behind stack traces, in either look (VEY-118)", async ({ page }) => {
    for (const look of ["console", "forecast"] as const) {
      await answerApi(page, { look });
      await page.goto("/settings?section=Code");

      const card = page.getByRole("article", { name: "payments-gateway" });
      await expect(card).toContainText("GitHub · shop/payments · main");
      await expect(card).toContainText("Token kept");
      await expect(page.getByRole("button", { name: "+ Add code source" })).toBeVisible();
      expect(await scrollsSideways(page)).toBe(false);
    }
  });

  test("reads out the indexed log properties, short in Simple, at every size and in the dark (ADR 0063)", async ({
    page,
  }) => {
    for (const scheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await answerApi(page, { look: "console" });
      await page.goto("/settings?section=Logs");

      const elapsed = page.getByRole("article", { name: "Elapsed" });
      await expect(elapsed).toContainText("Automatic");
      await expect(elapsed).toContainText("Indexed on all 16 days");
      await expect(elapsed).toContainText("184 MB on disk");
      await expect(elapsed).toContainText("Searched on 6 of the last 7 days, in 412 queries.");
      await expect(page.getByRole("article", { name: "Tenant" })).toContainText("Building: 3 of 16 days indexed");
      await expect(page.getByRole("region", { name: "Next in line" })).toContainText("CustomerId");
      await expect(page.getByRole("region", { name: "Forbidden" })).toContainText("user.email");
      await expect(page.getByRole("button", { name: "Pin it" })).toBeVisible();
      expect(await scrollsSideways(page)).toBe(false);

      // Simple keeps each property and its state; why, what waits, and the forms are Advanced.
      await page.getByRole("button", { name: "Advanced view" }).click();
      await page.getByRole("menuitemradio", { name: /^Simple/ }).click();
      await expect(elapsed).toContainText("Indexed on all 16 days");
      await expect(page.getByText("Searched on 6 of the last 7 days, in 412 queries.")).toBeHidden();
      await expect(page.getByRole("region", { name: "Next in line" })).toBeHidden();
      await expect(page.getByRole("button", { name: "Pin it" })).toBeHidden();
      expect(await scrollsSideways(page)).toBe(false);
      await page.evaluate(() => localStorage.removeItem("veyra.view"));
    }
  });

  test("lists the drop and keep rules with what they match, at every size and in the dark (ADR 0060)", async ({
    page,
  }) => {
    for (const scheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await answerApi(page, { look: "console" });
      await page.goto("/settings?section=Logs");

      const health = page.getByRole("article", { name: "Drop service:health-check" });
      await expect(health).toContainText("1,200 dropped in the last hour");
      await expect(health).toContainText(/Matched [\d,]+ lines in the last 24 hours: saves about/);
      await expect(page.getByRole("article", { name: "Drop level<info AND service:checkout" })).toContainText("Off");
      await expect(page.getByRole("article", { name: "Keep level>=error" })).toContainText("90 days");
      await expect(page.getByText("Every line is kept 14 days; lines a rule matches are kept longer.")).toBeVisible();
      await expect(page.getByLabel("Keep lines that match")).toBeVisible();
      expect(await scrollsSideways(page)).toBe(false);

      // Simple keeps the rules and what they match; the forms that add one are Advanced.
      await page.getByRole("button", { name: "Advanced view" }).click();
      await page.getByRole("menuitemradio", { name: /^Simple/ }).click();
      await expect(health).toContainText("1,200 dropped in the last hour");
      await expect(page.getByLabel("Keep lines that match")).toBeHidden();
      expect(await scrollsSideways(page)).toBe(false);
      await page.evaluate(() => localStorage.removeItem("veyra.view"));
    }
  });

  test("lists the browser apps with their sites, limits, and last hour, in either look (VEY-95)", async ({ page }) => {
    for (const look of ["console", "forecast"] as const) {
      await answerApi(page, { look });
      await page.goto("/settings?section=Browser");

      const card = page.getByRole("article", { name: "Shop web app" });
      await expect(card).toContainText("shop-web · production · key vbk_AbCdEfGh…");
      await expect(card).toContainText("3 refused by site");
      await expect(card.getByRole("link", { name: "shop-web" })).toHaveAttribute("href", "/services/shop-web");
      await expect(page.getByRole("button", { name: "+ Add browser app" })).toBeVisible();
      expect(await scrollsSideways(page)).toBe(false);

      await page.getByRole("button", { name: "+ Add browser app" }).click();
      const panel = page.getByRole("dialog", { name: "Add a browser app" });
      await expect(panel.getByText("Personal data, removed before storing")).toBeVisible();
      expect(await scrollsSideways(page)).toBe(false);
      await panel.getByRole("button", { name: "Close" }).click();
    }
  });

  test("shows AI access: keys, a new key, and the calls live with what the agent got (ADR 0084)", async ({ page }) => {
    for (const look of ["console", "forecast"] as const) {
      await answerApi(page, { look });
      await page.addInitScript(() => localStorage.setItem("veyra.view", "advanced"));
      await page.goto("/settings?section=AiAccess");

      await expect(page.getByRole("switch", { name: "Let AI agents read Veyra" })).toBeVisible();
      const row = page.getByRole("row", { name: /Claude Code · Ana/ });
      await expect(row).toContainText("SQL text");
      await expect(row).toContainText("412");
      expect(await scrollsSideways(page)).toBe(false);
      // A phone widens its window to fit a page too wide, which scrollsSideways cannot see.
      expect(await page.evaluate(() => window.innerWidth)).toBe(page.viewportSize()?.width);

      await page.getByRole("button", { name: "+ New key" }).click();
      const sheet = page.getByRole("dialog", { name: "New AI agent key" });
      await expect(sheet.getByText("masked in every answer")).toBeVisible();
      expect(await scrollsSideways(page)).toBe(false);
      await page.keyboard.press("Escape");

      await page.getByRole("tab", { name: /Activity/ }).click();
      await expect(page).toHaveURL(/tab=activity/);
      await expect(page.getByText("Live · new calls appear as they happen")).toBeVisible();
      await page.getByRole("button", { name: /Open the call to search_logs/ }).click();
      const call = page.getByRole("dialog", { name: /search_logs/ });
      await expect(call).toContainText("Payment declined for [masked email]");
      await expect(page).toHaveURL(/call=c1/);
      expect(await scrollsSideways(page)).toBe(false);
    }
  });

  test("asks the server which settings to list for the section, the search, and the view", async ({ page }) => {
    // The server decides what is listed (VEY-67), so each choice must reach it.
    await answerApi(page, { look: "forecast" });
    const asked = (name: string, value: string) =>
      page.waitForRequest((request) => {
        const url = new URL(request.url());

        return url.pathname === "/api/v1/settings/listing" && url.searchParams.get(name) === value;
      });

    const section = asked("section", "Email");
    await page.goto("/settings?section=Email");
    await section;

    const search = asked("search", "lock");
    await page.getByRole("searchbox", { name: "Find a setting" }).fill("lock");
    await search;
    await expect(
      page
        .getByRole("spinbutton", { name: /Lock an account after/ })
        .or(page.getByRole("textbox", { name: /Lock an account after/ })),
    ).toBeVisible();
  });

  test("changes a rule's threshold, reviews it, and saves it at every size", async ({ page }) => {
    await answerApi(page, { look: "forecast" });
    await page.goto("/settings?section=Rules");

    const warning = page.getByRole("textbox", { name: "Error rate, Warning from" });
    await expect(warning).toHaveValue("1");
    expect(await scrollsSideways(page)).toBe(false);

    await warning.fill("2");
    const bar = page.getByRole("region", { name: "Unsaved changes" });
    await expect(bar).toContainText("Error rate, Warning from: 1 % to 2 %");
    await bar.getByRole("button", { name: "Review and save" }).click();

    const dialog = page.getByRole("dialog", { name: "Review 1 change" });
    await expect(dialog).toContainText("1 % → 2 %");
    expect(await scrollsSideways(page)).toBe(false);
    await dialog.getByRole("button", { name: "Save 1 change" }).click();

    await expect(page.getByRole("status")).toHaveText("Saved. Veyra uses the new values now.");
    await expect(bar).toBeHidden();
  });

  test("lays out the sections beside the settings, or as a list on a phone", async ({ page }, testInfo) => {
    await answerApi(page, { look: "forecast" });
    await page.goto("/settings");

    const sections = page.getByRole("navigation", { name: "Settings sections" });
    await expect(sections.getByRole("link", { name: /Alert rules/ })).toBeVisible();

    if (testInfo.project.name === "phone") {
      // A list first; a section opens on its own, and the trail in the bar leads back.
      await expect(page.getByRole("textbox", { name: "Logs, Keep" })).toBeHidden();
      await sections.getByRole("link", { name: /Alert rules/ }).click();
      await expect(page.getByRole("textbox", { name: "Error rate, Warning from" })).toBeVisible();
      await expect(sections).toBeHidden();
      await page.getByRole("navigation", { name: "Where you are" }).getByRole("link", { name: "Settings" }).click();
      await expect(sections).toBeVisible();
    } else {
      await expect(page.getByRole("textbox", { name: "Logs, Keep" })).toBeVisible();
      const list = await sections.boundingBox();
      const card = await page.getByRole("region", { name: "Logs" }).boundingBox();
      expect((card?.x ?? 0) > (list?.x ?? 0) + (list?.width ?? 0) - 1).toBe(true);
    }

    expect(await scrollsSideways(page)).toBe(false);
  });

  test("finds a setting with Ctrl+K and the keyboard alone", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === "phone", "Phones have no keyboard shortcuts.");
    await answerApi(page, { look: "forecast" });
    await page.goto("/settings");
    await expect(page.getByRole("textbox", { name: "Logs, Keep" })).toBeVisible();

    await page.keyboard.press("Control+k");
    await page.keyboard.type("smtp server");

    await expect(page.getByRole("searchbox", { name: "Find a setting" })).toBeFocused();
    await expect(page.getByRole("textbox", { name: "Email server, Server" })).toHaveValue("smtp.example.com");
  });

  test("starts Simple and shows every setting in Advanced, remembering the choice", async ({ page }) => {
    await answerApi(page, { look: "forecast", view: "simple" });
    await page.goto("/settings?section=Rules");

    const interval = page.getByRole("textbox", { name: /Check the rules every/ });
    await expect(page.getByRole("textbox", { name: "Error rate, Warning from" })).toBeVisible();
    await expect(interval).toBeHidden();

    await page.getByRole("group", { name: "View" }).getByRole("button", { name: "Advanced" }).click();
    await expect(interval).toBeVisible();
    expect(await scrollsSideways(page)).toBe(false);

    await page.reload();
    await expect(interval).toBeVisible();
  });

  test("opens the history and closes it with Escape", async ({ page }) => {
    await answerApi(page, { look: "forecast" });
    await page.goto("/settings");

    await page.getByRole("button", { name: "History" }).click();
    const history = page.getByRole("complementary", { name: "Settings history" });
    await expect(history).toContainText("3 s → 2 s");
    await expect(history).toContainText("SQL Server · sql-prod-01");
    await expect(history).toContainText("Changed port, password");
    expect(await scrollsSideways(page)).toBe(false);

    await page.keyboard.press("Escape");
    await expect(history).toBeHidden();
  });

  test("is reached from the sidebar's admin group", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === "phone", "The phone opens the sidebar from the top bar.");
    await answerApi(page, { look: "forecast" });
    await page.goto("/");

    await page.getByRole("link", { name: "Settings" }).click();

    await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible();
  });

  test("reads well in the dark theme", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await answerApi(page, { look: "forecast" });
    await page.goto("/settings?section=Rules");

    const card = page.getByRole("region", { name: "Error rate" });
    await expect(card).toBeVisible();
    const colors = await card.evaluate((element) => {
      const style = getComputedStyle(element);

      return { background: style.backgroundColor, color: style.color };
    });
    expect(colors.background).not.toBe(colors.color);
  });

  test("clears all telemetry once the site's name is typed, at every size", async ({ page }) => {
    await answerApi(page, { look: "forecast" });
    let cleared: unknown = null;
    await page.route("**/api/v1/settings/clear-telemetry", async (route) => {
      cleared = route.request().postDataJSON();
      await route.fulfill({ status: 204 });
    });
    await page.goto("/settings?section=Data");

    const panel = page.getByRole("region", { name: "Clear all telemetry" });
    const button = panel.getByRole("button", { name: "Clear all telemetry" });
    await expect(button).toBeDisabled();
    expect(await scrollsSideways(page)).toBe(false);

    await panel.getByRole("textbox").fill("localhost");
    await button.click();

    await expect(panel.getByRole("status")).toContainText("Cleared.");
    expect(cleared).toEqual({ confirm: "localhost" });
  });

  test("previews the weekly digest on the Email section, in either look and at every size (VEY-101)", async ({
    page,
  }) => {
    for (const look of ["console", "forecast"] as const) {
      await answerApi(page, { look });
      await page.route("**/api/v1/digest/preview", (route) =>
        route.fulfill({
          json: {
            from: "2026-11-23T08:00:00Z",
            to: "2026-11-30T08:00:00Z",
            subject: "[Veyra] Weekly digest, 23 Nov to 30 Nov 2026: 3 alerts raised, 1 job failing",
            body:
              "Veyra's week from Mon 23 Nov 08:00 to Mon 30 Nov 08:00 (UTC).\n\nAlerts\n" +
              "production: 2 alerts raised (1 warning), 1 resolved.\nEvery alert of the week: " +
              "https://veyra.example.com/alerts?from=2026-11-23T08%3A00%3A00.000Z&to=2026-11-30T08%3A00%3A00.000Z\n",
            channels: ["On-call"],
          },
        }),
      );
      await page.goto("/settings?section=Email");

      const panel = page.getByRole("region", { name: "Weekly digest preview" });
      await panel.getByRole("button", { name: "Show the preview" }).click();

      await expect(panel).toContainText("3 alerts raised, 1 job failing");
      await expect(panel).toContainText("Goes to On-call.");
      await expect(panel.getByLabel("The digest's text")).toContainText("Every alert of the week");
      expect(await scrollsSideways(page)).toBe(false);
    }
  });

  test("previews the digest's slowest routes, top waits, and late jobs (VEY-123)", async ({ page }, testInfo) => {
    await answerApi(page, { look: "console" });
    await page.route("**/api/v1/digest/preview", (route) =>
      route.fulfill({
        json: {
          from: "2026-11-23T08:00:00Z",
          to: "2026-11-30T08:00:00Z",
          subject: "[Veyra] Weekly digest, 23 Nov to 30 Nov 2026: 1 job failing",
          body: "Veyra's week from Mon 23 Nov 08:00 to Mon 30 Nov 08:00 (UTC).\n\nSpeed\nSlowest services by p95:\n- orders-api (production): 1.8 s, 1.2 s the week before, 120,000 requests: https://veyra.example.com/metrics/services/orders-api?from=2026-11-23T08%3A00%3A00.000Z&to=2026-11-30T08%3A00%3A00.000Z\n  slowest route GET /orders/{id}: 2.4 s, 3,200 requests: https://veyra.example.com/services/orders-api/routes/GET%20%2Forders%2F%7Bid%7D?from=2026-11-23T08%3A00%3A00.000Z&to=2026-11-30T08%3A00%3A00.000Z\n\nJob runs\nnightly-import on sql-01 (production): 5 of 7 runs succeeded (71%), 2 failed: https://veyra.example.com/jobs/abc?from=2026-11-23T08%3A00%3A00.000Z&to=2026-11-30T08%3A00%3A00.000Z\n1 SQL Agent job ran late, 15 minutes or more past its schedule:\n- Nightly ETL on sql-01 (production): https://veyra.example.com/databases/microsoft.sql_server/sql-01/jobs\n\nHosts and databases\n- web-01 /data: 81% full, full in 23 days.\nWaited on most:\n- sql-01 (production): 12 h in all, mostly Waiting for a lock (LCK_M_X) 8 h, Reading data pages from disk (PAGEIOLATCH_SH) 30 min: https://veyra.example.com/databases/microsoft.sql_server/sql-01/waits?from=2026-11-23T08%3A00%3A00.000Z&to=2026-11-30T08%3A00%3A00.000Z\n",
          channels: ["On-call"],
        },
      }),
    );
    await page.goto("/settings?section=Email");

    const panel = page.getByRole("region", { name: "Weekly digest preview" });
    await panel.getByRole("button", { name: "Show the preview" }).click();

    const text = panel.getByLabel("The digest's text");
    await expect(text).toContainText("slowest route GET /orders/{id}: 2.4 s");
    await expect(text).toContainText("1 SQL Agent job ran late");
    await expect(text).toContainText("Waited on most:");
    expect(await scrollsSideways(page)).toBe(false);
    await panel.screenshot({ path: testInfo.outputPath("digest-preview.png") });
  });
});
