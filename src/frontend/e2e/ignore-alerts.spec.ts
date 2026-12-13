import { expect, test } from "@playwright/test";

import { answerApi } from "./api";

test.describe("Ignoring an alert (ADR 0031)", () => {
  test("ignores an alert from Needs attention, lists it on the rule's page, and stops ignoring it", async ({
    page,
  }) => {
    await answerApi(page);
    await page.goto("/");

    const needs = page.getByRole("region", { name: "Needs attention" });
    await expect(needs).toContainText("payments-gateway");

    await needs
      .getByRole("listitem")
      .filter({ hasText: "payments-gateway" })
      .getByRole("button", { name: "Ignore this alert" })
      .click();
    const menu = page.getByRole("dialog", { name: "Ignore this alert" });
    await expect(menu).toBeVisible();
    // An Admin may also turn the rule off everywhere, on the Settings screen opened at just that rule (VEY-235).
    await expect(menu.getByRole("link", { name: /Turn off error rate everywhere/ })).toHaveAttribute(
      "href",
      "/settings?section=Rules&rule=error-rate",
    );
    // The menu stays on the screen, even on a phone.
    const box = await menu.boundingBox();
    const width = page.viewportSize()?.width ?? 0;
    expect(box && box.x >= 0 && box.x + box.width <= width).toBe(true);

    await menu.getByText("1 day").click();
    const made = page.waitForRequest(
      (request) => request.url().endsWith("/api/v1/alerts/ignores") && request.method() === "POST",
    );
    await menu.getByRole("button", { name: /Ignore error rate on payments-gateway/ }).click();

    expect((await made).postDataJSON()).toEqual({
      rule: "error-rate",
      kind: "service",
      name: "payments-gateway",
      part: null,
      hours: 24,
    });
    await expect(menu).toBeHidden();
    await expect(needs).not.toContainText("payments-gateway");

    await page.goto("/alerts/rules/error-rate");
    const ignored = page.getByRole("region", { name: "Ignored" });
    await expect(ignored).toContainText("payments-gateway");
    await expect(ignored).toContainText(/24 h left · by Lena Admin|23 h left · by Lena Admin/);

    await ignored.getByRole("button", { name: "Stop ignoring" }).click();
    await expect(page.getByRole("region", { name: "Ignored" })).toBeHidden();
  });
});
