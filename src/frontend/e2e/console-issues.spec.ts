import { expect, test } from "@playwright/test";

import { answerApi } from "./api";

test.describe("Issues (VEY-98, ADR 0036)", () => {
  test("lists the issues of the range with what they say about releases", async ({ page }, testInfo) => {
    await answerApi(page, { look: "console" });
    await page.goto("/issues");

    const list = page.getByRole("region", { name: "Issues" });
    const psp = list.getByRole("row", { name: /TimeoutException: The PSP did not answer/ });
    await expect(psp).toContainText("Regressed in 2.4.1");
    await expect(psp).toContainText("128");
    await expect(list.getByRole("row", { name: /NullReferenceException/ })).toContainText("New in 5.1.0");

    if (testInfo.project.name !== "phone") {
      await expect(page.getByRole("link", { name: "Issues" }).first()).toHaveAttribute("aria-current", "page");
    }

    expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
  });

  test("opens an issue with its stack trace and latest errors, and resolves it", async ({ page }) => {
    await answerApi(page, { look: "console" });
    await page.goto("/issues");
    await page.getByRole("link", { name: /^TimeoutException: The PSP did not answer within <n> ms$/ }).click();

    await expect(page.getByRole("heading", { level: 1 })).toContainText("TimeoutException");
    await expect(page.getByText("Came back")).toContainText("in 2.4.1 after it was resolved in 2.4.0");
    await expect(page.getByRole("list", { name: "Stack trace" })).toContainText("PspClient.AuthorizeAsync");
    await expect(page.getByRole("region", { name: "Latest errors" })).toContainText("Payment declined by PSP");
    await expect(page.getByRole("link", { name: "Show all →" })).toHaveAttribute(
      "href",
      /\/logs\?q=service%3Apayments-gateway/,
    );

    const resolved = page.waitForRequest(
      (request) => request.method() === "POST" && request.url().endsWith("/api/v1/issues/42/resolve"),
    );
    await page.getByRole("button", { name: "Resolve" }).click();
    await resolved;
    await expect(page.getByText(/Resolved by Ana Admin/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Reopen" })).toBeVisible();
  });

  test("lists the issues in the Forecast look too", async ({ page }) => {
    await answerApi(page, { look: "forecast" });
    await page.goto("/issues");

    await expect(
      page.getByRole("link", { name: /^TimeoutException: The PSP did not answer within <n> ms$/ }),
    ).toBeVisible();
  });
});
