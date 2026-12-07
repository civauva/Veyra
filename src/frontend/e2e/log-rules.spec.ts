import { expect, type Page, test } from "@playwright/test";

import { openLogRule } from "../src/alerts/testAlerts";
import { billingRule } from "../src/alerts/testLogRules";
import { answerApi } from "./api";

/** Whether the page scrolls sideways, which no screen may on any size (ADR 0058). */
async function scrollsSideways(page: Page): Promise<boolean> {
  return page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
}

test.describe("Alerts on your own log queries (VEY-196, ADR 0060)", () => {
  test("turns Explore's query into a rule, previews its day, and saves it", async ({ page }, testInfo) => {
    await answerApi(page, { look: "console" });
    await page.goto("/explore/logs?q=service%3Apayments-gateway+level%3E%3Derror");

    await page.getByRole("link", { name: "Alert on this" }).click();
    await expect(page).toHaveURL(/\/alerts\/log-rules\/new\?q=service%3Apayments-gateway/);
    await expect(page.getByRole("heading", { level: 1, name: "New alert rule from a log query" })).toBeVisible();
    await expect(page.getByPlaceholder("billing", { exact: true })).toHaveValue("payments-gateway");

    // The preview: a bar per window, the threshold across, and where it would have fired.
    const preview = page.getByRole("region", { name: /Preview/ });
    await expect(preview.getByText("It would have fired once")).toBeVisible();
    await expect(preview.getByRole("link").first()).toHaveAttribute("href", /\/explore\/logs\?/);
    expect(await scrollsSideways(page)).toBe(false);

    for (const scheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.screenshot({ path: testInfo.outputPath(`log-rule-editor-${scheme}.png`), fullPage: true });
    }

    await page.emulateMedia({ colorScheme: "light" });
    await page.getByLabel("Name").fill("Payments failing");
    await page.getByLabel(/^What it means/).fill("Payments fail for customers.");
    await page.getByLabel(/^How to fix it/).fill("Open the lines and check the provider.");
    await page.getByRole("button", { name: "Save rule" }).click();

    await expect(page).toHaveURL(/\/alerts\/log-rules\/5e0f6a7b-0000-4000-8000-0000000000aa$/);
    await expect(page.getByRole("status")).toHaveText("Saved.");
  });

  test("lists your rules beside the built-in ones and opens each", async ({ page }, testInfo) => {
    await answerApi(page, { look: "console" });
    await page.goto("/alerts");

    const rules = page.getByRole("region", { name: "Your rules" });
    await rules.scrollIntoViewIfNeeded();
    await expect(rules.getByText("2 of 200")).toBeVisible();
    await expect(rules.getByText("query broken")).toBeVisible();
    expect(await scrollsSideways(page)).toBe(false);

    for (const scheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await rules.screenshot({ path: testInfo.outputPath(`your-rules-${scheme}.png`) });
    }

    await rules
      .getByRole("link", { name: /Billing charges failing/ })
      .first()
      .click();
    await expect(page).toHaveURL(new RegExp(`/alerts/log-rules/${billingRule.id}$`));
    await expect(page.getByRole("heading", { level: 1, name: "Billing charges failing" })).toBeVisible();
  });

  test("an alert from a rule charts its lines and says the rule's own words", async ({ page }, testInfo) => {
    await answerApi(page, { look: "console", alert: openLogRule });
    await page.goto(`/alerts/${openLogRule.id}?from=2026-11-10T06:20:00Z&to=2026-11-10T07:40:00Z`);

    const chart = page.getByRole("region", { name: /Lines in 5 minutes/ });
    await expect(chart).toBeVisible();
    await expect(page.getByText("Customers cannot pay: charges are being declined or failing.")).toBeVisible();
    await expect(page.getByRole("region", { name: "Rule" })).toContainText("Editors change it on its page");
    expect(await scrollsSideways(page)).toBe(false);

    for (const scheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.screenshot({ path: testInfo.outputPath(`log-rule-alert-${scheme}.png`), fullPage: true });
    }
  });
});
