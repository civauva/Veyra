import { expect, test } from "@playwright/test";

import { answerApi } from "./api";

/** Explore's Logs tab counting the orders' lines by Tenant over the last 24 hours. */
const grouped = `/explore/logs?${new URLSearchParams({ q: "service:orders | count by Tenant", range: "24h" }).toString()}`;

test.describe("Log groups (ADR 0060 section 8)", () => {
  for (const scheme of ["light", "dark"] as const) {
    test(`counts the lines by Tenant in Simple, the four largest leading to their lines, in ${scheme}`, async ({
      page,
    }, testInfo) => {
      await page.emulateMedia({ colorScheme: scheme });
      await answerApi(page, { look: "console", view: "simple" });
      await page.goto(grouped);

      const groups = page.getByRole("region", { name: "Groups" });
      await expect(groups.getByText(/acme has the most lines, 600 of 1,000/)).toBeVisible();
      await expect(page.getByRole("region", { name: "Lines" })).toHaveCount(0);
      await expect(page.getByText(/lines match the query/)).toHaveCount(0);

      const bars = groups.getByRole("group", { name: /The largest groups by Tenant/ });
      await expect(bars.getByRole("listitem")).toHaveCount(4);

      const sideways = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
      expect(sideways).toBe(false);
      await page.screenshot({ path: testInfo.outputPath(`log-groups-simple-${scheme}.png`), animations: "disabled" });

      await bars.getByRole("link", { name: /^acme/ }).click();
      await expect(page).toHaveURL(/q=service%3Aorders\+AND\+Tenant%3Aacme/);
    });
  }

  test("lists every group in Advanced and pins the count to the Overview", async ({ page }, testInfo) => {
    await answerApi(page, { look: "console", view: "advanced" });
    await page.goto(grouped);

    const groups = page.getByRole("region", { name: "Groups" });
    const table = groups.getByRole("table");
    await expect(table.getByRole("row")).toHaveCount(7);
    await expect(table.getByRole("row").last()).toContainText("The rest");
    await page.screenshot({ path: testInfo.outputPath("log-groups-advanced.png"), animations: "disabled" });

    await groups.getByRole("button", { name: "Pin to Overview" }).click();
    await groups.getByRole("link", { name: "Pinned to your Overview →" }).click();

    const tile = page.getByRole("region", { name: /Log lines by Tenant/ });
    await expect(tile).toBeVisible();
    await expect(tile.getByRole("link", { name: /^(acme|globex|initech|umbrella|hooli) / })).toHaveCount(4);
    await tile.screenshot({ path: testInfo.outputPath("log-groups-tile.png"), animations: "disabled" });
  });
});
