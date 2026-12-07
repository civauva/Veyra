import { expect, test } from "@playwright/test";

import { answerApi } from "./api";
import { deadMarks, scrollsSideways } from "./marks";

const sqlProd = "/databases/microsoft.sql_server/sql-prod-01";

test.describe("Advice (VEY-208, ADR 0067)", () => {
  test("lists the top three in Simple, with a count per thing, as a tab of the Overview", async ({ page }) => {
    await answerApi(page, { look: "console", view: "simple" });
    const asked = page.waitForRequest((request) => new URL(request.url()).pathname === "/api/v1/advice");
    await page.goto("/advice");

    expect(new URL((await asked).url()).searchParams.get("limit")).toBe("3");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Advice");
    await expect(page.getByText(/5 recommendations on 3 things/)).toBeVisible();
    await expect(
      page.getByRole("navigation", { name: "Overview" }).getByRole("link", { name: "Advice" }),
    ).toHaveAttribute("aria-current", "page");

    const rows = page.getByRole("list", { name: "Recommendations" }).getByRole("listitem");
    await expect(rows).toHaveCount(3);
    // The server's order: what needs care first, then by impact.
    await expect(rows.first()).toContainText("Max server memory is not set");
    await expect(rows.first()).toContainText("Needs care");
    // Simple leaves out why, the script, and since when.
    await expect(page.getByText("SQL Server may take the host's memory")).toBeHidden();

    const things = page.getByRole("list", { name: "Advice per thing" });
    await expect(things.getByRole("link", { name: /sql-prod-01/ })).toContainText("3");
    await expect(page.getByText(/The top 3 of 5/)).toBeVisible();

    expect(await deadMarks(page)).toEqual([]);
    expect(await scrollsSideways(page)).toBe(false);
  });

  for (const scheme of ["light", "dark"] as const) {
    test(`keeps the filters compact on a 375 px phone in Simple, in the ${scheme} theme`, async ({
      page,
    }, testInfo) => {
      test.skip(testInfo.project.name !== "phone", "The compact filters are the phone's.");
      await page.setViewportSize({ width: 375, height: 812 });
      await page.emulateMedia({ colorScheme: scheme });
      await answerApi(page, { look: "console", view: "simple" });
      await page.goto("/advice?range=24h");

      const filters = page.getByRole("group", { name: "Filters" });
      const sources = filters.getByRole("group", { name: "Source" });
      await expect(sources.getByRole("button", { name: "All sources" })).toHaveAttribute("aria-pressed", "true");

      // The sources stay on one line that scrolls sideways by itself; the three choices share the next line.
      const tops = await sources
        .getByRole("button")
        .evaluateAll((buttons) => buttons.map((button) => Math.round(button.getBoundingClientRect().top)));
      expect(new Set(tops).size).toBe(1);
      const choices = await Promise.all(
        ["Kind", "Environment", "Order"].map(async (name) => (await filters.getByLabel(name).boundingBox())?.y ?? -1),
      );
      expect(new Set(choices.map(Math.round)).size).toBe(1);
      expect((await filters.boundingBox())?.height ?? 0).toBeLessThanOrEqual(110);
      expect(await scrollsSideways(page)).toBe(false);

      // The keyboard reaches the last source, which scrolls into view, and the choice goes to the address.
      await sources.getByRole("button", { name: "All sources" }).focus();
      for (let step = 0; step < 4; step += 1) {
        await page.keyboard.press("Tab");
      }
      const tuning = sources.getByRole("button", { name: "Tuning advice" });
      await expect(tuning).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(page).toHaveURL(/\/advice\?range=24h&source=Tuning$/);
      await expect(tuning).toBeInViewport();

      await page.keyboard.press("Tab");
      await expect(filters.getByLabel("Kind")).toBeFocused();
      await filters.getByLabel("Order").selectOption("newest");
      await expect(page).toHaveURL(/source=Tuning&sort=newest/);
      expect(await scrollsSideways(page)).toBe(false);
    });
  }

  test("filters in the address and on the server, and pages in Advanced", async ({ page }) => {
    await answerApi(page, { look: "console", view: "advanced" });
    await page.goto("/advice?range=7d");

    const list = page.getByRole("list", { name: "Recommendations" });
    await expect(list.getByRole("listitem")).toHaveCount(5);
    await expect(page.getByText("SQL Server may take the host's memory from the operating system.")).toBeVisible();
    await expect(
      page.getByLabel("The script for An index on Orders (CustomerId, CreatedAt)", { exact: true }),
    ).toContainText("CREATE INDEX");
    await expect(
      page.getByRole("button", { name: "Copy: The script for An index on Orders (CustomerId, CreatedAt)" }),
    ).toBeVisible();
    await expect(page.getByText(/back since/)).toBeVisible();

    const tuning = page.waitForRequest((request) => request.url().includes("/api/v1/advice?source=Tuning"));
    await page.getByRole("group", { name: "Source" }).getByRole("button", { name: "Tuning advice" }).click();
    await tuning;
    await expect(page).toHaveURL(/\/advice\?range=7d&source=Tuning$/);
    await expect(list.getByRole("listitem")).toHaveCount(2);

    await page.getByRole("combobox", { name: "Order" }).selectOption("newest");
    await expect(page).toHaveURL(/source=Tuning&sort=newest/);

    // Back returns to the list as it was.
    await page.getByRole("link", { name: "Plan uses a key lookup per row" }).click();
    await expect(page).toHaveURL(/\/queries\/0xABC\?range=7d/);
    await page.goBack();
    await expect(page).toHaveURL(/source=Tuning&sort=newest/);
    await expect(
      page.getByRole("group", { name: "Source" }).getByRole("button", { name: "Tuning advice" }),
    ).toHaveAttribute("aria-pressed", "true");
    expect(await scrollsSideways(page)).toBe(false);
  });

  test("picks a thing, opens a row with the range, and leads back", async ({ page }) => {
    await answerApi(page, { look: "console", view: "advanced" });
    await page.goto("/advice?range=24h");

    await page
      .getByRole("list", { name: "Advice per thing" })
      .getByRole("link", { name: /sql-prod-01/ })
      .click();
    await expect(page).toHaveURL(/thing=database%3A%3Amicrosoft\.sql_server\+sql-prod-01/);
    await expect(page.getByRole("list", { name: "Recommendations" }).getByRole("listitem")).toHaveCount(3);
    const trail = page.getByRole("navigation", { name: "Where you are" });
    await expect(trail).toContainText("sql-prod-01");

    // A click on the row, not only its title, opens where it was found.
    await page.getByText("How to fix:").first().click();
    await expect(page).toHaveURL(new RegExp(`${sqlProd}/server\\?range=24h`));
    await page.goBack();

    await trail.getByRole("link", { name: "Advice" }).click();
    await expect(page).toHaveURL(/\/advice\?range=24h$/);
  });

  test("shows a thing's Advice area with its blue count, and leads to the screen", async ({ page }) => {
    await answerApi(page, { look: "console", view: "simple" });
    await page.goto(`${sqlProd}?range=24h`);

    const areas = page.getByRole("navigation", { name: "Areas" });
    const advice = areas.getByRole("link", { name: /^Advice/ });
    await expect(advice).toContainText("3");
    await expect(advice.locator(".thing-dot")).toHaveClass(/advice/);

    await advice.click();
    await expect(page).toHaveURL(new RegExp(`${sqlProd}/advice\\?range=24h`));
    const area = page.getByRole("region", { name: "Advice for sql-prod-01" });
    await expect(area).toContainText("3 recommendations; 1 needs care.");
    await expect(area.getByRole("listitem")).toHaveCount(3);

    await area.getByRole("link", { name: /All advice for sql-prod-01 on the Advice screen/ }).click();
    await expect(page).toHaveURL(/\/advice\?range=24h&thing=database/);
    await expect(page.getByRole("link", { name: /sql-prod-01/ }).first()).toBeVisible();
    expect(await scrollsSideways(page)).toBe(false);
  });

  test("a thing without advice has no Advice area", async ({ page }) => {
    await answerApi(page, { look: "console" });
    await page.goto("/services/payments-gateway?environment=production");

    await expect(page.getByRole("navigation", { name: "Areas" }).getByRole("link", { name: /^Now/ })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Areas" }).getByRole("link", { name: /^Advice/ })).toHaveCount(0);
  });

  test("lists the advice in the Forecast look too, and a host's Advice area", async ({ page }) => {
    await answerApi(page, { look: "forecast", view: "advanced" });
    await page.goto("/advice");

    await expect(page.getByRole("link", { name: "Max server memory is not set" })).toBeVisible();

    await page.goto("/hosts/web-01/advice");
    await expect(page.getByRole("region", { name: "Advice for web-01" })).toContainText(
      "Disk /var/log is full in 11 days",
    );
    expect(await scrollsSideways(page)).toBe(false);
  });
});
