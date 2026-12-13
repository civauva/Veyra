import { expect, test, type Page } from "@playwright/test";

import { stormSnapshot } from "../src/home/testSnapshots";
import { checkoutHomeAlerts, checkoutIncident } from "../src/incidents/testIncidents";
import { answerApi } from "./api";

/** Whether the page scrolls sideways, which no screen may at any size. */
async function scrollsSideways(page: Page): Promise<boolean> {
  return page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
}

test.describe("An incident in a thing's shape (ADR 0058)", () => {
  for (const scheme of ["light", "dark"] as const) {
    test(`leads from the Overview to the incident, its cause, and the cause's page, in the ${scheme} theme`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await answerApi(page, {
        look: "console",
        // Needs attention is a tile people may put on their Advanced board; Simple opens with the cards (ADR 0081).
        view: "advanced",
        home: { ...stormSnapshot, alerts: checkoutHomeAlerts },
      });
      await page.goto("/");

      // The three alerts of INC-51 are one line; the lone error rate keeps its own, which opens its service.
      const needs = page.getByRole("region", { name: "Needs attention" });
      await expect(needs.getByRole("listitem")).toHaveCount(2);
      await expect(needs.getByRole("link", { name: /payments-gateway/ })).toHaveAttribute(
        "href",
        /^\/services\/payments-gateway/,
      );

      const line = needs.getByRole("link", { name: /orders-api answers slowly/ });
      await expect(line).toContainText("3 things, one likely cause: sql-01");
      await line.click();

      // The incident's row, strip, and Now.
      await expect(page).toHaveURL(/\/incidents\/inc-51(\?|$)/);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(checkoutIncident.title);
      await expect(page.getByText("Nobody has acknowledged it")).toBeVisible();

      const strip = page.getByRole("navigation", { name: "In the incident" });
      await expect(strip.getByRole("link")).toHaveText(["Now", "sql-01cause", "orders-api", "billing-api", "Timeline"]);
      await expect(page.getByRole("region", { name: "sql-01 is the likely cause" })).toContainText(
        "orders-api and billing-api depend on it, so they suffer too.",
      );
      expect(await scrollsSideways(page)).toBe(false);

      // The cause opens under the strip, at the area its alert is about, as its own page draws it.
      await strip.getByRole("link", { name: /sql-01/ }).click();
      await expect(page).toHaveURL(/\/incidents\/inc-51\/database\/microsoft\.sql_server%20sql-01/);
      await expect(strip.getByRole("link", { name: /sql-01/ })).toHaveAttribute("aria-current", "page");

      const cause = page.getByRole("region", { name: "SQL Server sql-01: 14 sessions are blocked" });
      await expect(cause).toContainText("sql-01's Blocking area, as on its own page");
      await expect(cause.locator(".embedded-page")).toBeVisible();
      // Only the incident's row has a heading of the first level: the thing's own row stays on its own page.
      await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
      expect(await scrollsSideways(page)).toBe(false);

      // Its own page is one click further, at the same area, with the way back to the incident.
      await cause.getByRole("link", { name: "sql-01's page ›" }).click();
      await expect(page).toHaveURL(/\/databases\/microsoft\.sql_server\/sql-01\/blocking/);
      await page.goBack();
      await expect(page).toHaveURL(/\/incidents\/inc-51\/database\//);
      await expect(page.getByRole("region", { name: "SQL Server sql-01: 14 sessions are blocked" })).toBeVisible();
    });
  }

  test("opens a thing of the incident straight from the Overview's line", async ({ page }) => {
    await answerApi(page, {
      look: "console",
      // Needs attention is a tile people may put on their Advanced board; Simple opens with the cards (ADR 0081).
      view: "advanced",
      home: { ...stormSnapshot, alerts: checkoutHomeAlerts },
    });
    await page.goto("/");

    await page
      .getByRole("region", { name: "Needs attention" })
      .getByLabel("In the incident")
      .getByRole("link", { name: "orders-api" })
      .click();
    await expect(page).toHaveURL(/\/incidents\/inc-51\/service\/orders-api/);
    await expect(page.getByRole("region", { name: /orders-api answers slowly/ })).toContainText(
      "orders-api's Routes area, as on its own page",
    );
  });

  test("tells the story on Timeline, and every alert in Advanced", async ({ page }) => {
    await answerApi(page, { look: "console" });
    await page.goto("/incidents/inc-51/timeline");

    await expect(page.getByRole("region", { name: "What happened" })).toContainText("the likely cause");
    await expect(page.getByRole("region", { name: "Every alert" }).getByRole("listitem")).toHaveCount(3);
    expect(await scrollsSideways(page)).toBe(false);
  });
});
