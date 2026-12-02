import { expect, test } from "@playwright/test";

import { checkoutId } from "../src/traces/testTraces";
import { answerApi } from "./api";

test.describe("Large traces (VEY-166)", () => {
  test("the N+1 card says how to fix it, and Show the first run brings the row into view", async ({
    page,
  }, testInfo) => {
    await answerApi(page);
    await page.goto(`/traces/${checkoutId}`);

    const card = page.getByRole("region", { name: "N+1 queries" });
    await expect(card.getByRole("heading", { name: "The same query ran 12 times in one request" })).toBeVisible();
    await expect(card.getByText("How to fix it")).toBeVisible();
    await expect(card.getByText(/db\.Customer/)).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath("n-plus-one-card.png"), fullPage: true });

    await page.getByRole("tab", { name: /Logs of this trace/ }).click();
    await card.getByRole("button", { name: "Show the first run" }).click();

    const row = page.getByRole("list", { name: "Spans" }).locator('[data-span="0000000000000004"]');
    await expect(row).toBeInViewport();
    await expect(row.getByRole("button", { name: /^SELECT payments\.customer/ })).toBeFocused();
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth > window.innerWidth ||
          [...document.querySelectorAll("main, .tr-n1")].some((box) => box.scrollWidth > box.clientWidth + 1),
      ),
    ).toBe(false);
  });

  test("a folded row opens its runs a page at a time, and the slowest run is shown", async ({ page }, testInfo) => {
    await answerApi(page);
    await page.goto(`/traces/${checkoutId}`);

    const waterfall = page.getByRole("list", { name: "Spans" });
    await expect(waterfall.getByText("×12")).toBeVisible();

    await page.getByRole("button", { name: /Show the slowest run/ }).click();

    const slowest = waterfall.locator('[data-span="00000000000000a7"]');
    await expect(slowest).toBeInViewport();
    await expect(slowest).toHaveClass(/selected/);
    await expect(waterfall.getByRole("button", { name: "Show 7 more of 7" })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath("folded-runs.png"), fullPage: true });
  });

  test("a span's attributes come in groups, long values on a line of their own", async ({ page }, testInfo) => {
    await answerApi(page);
    await page.goto(`/traces/${checkoutId}`);

    const span = page.getByRole("region", { name: "POST /authorize" });
    await expect(span.locator("summary", { hasText: "Request" })).toBeVisible();
    await expect(span.getByRole("button", { name: "Copy http.route" })).toBeVisible();
    await span.screenshot({ path: testInfo.outputPath("span-attributes.png") });
  });
});
