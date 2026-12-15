import { expect, test } from "@playwright/test";

import { answerApi } from "./api";

test.describe("The Overview opens with the answer (ADR 0081)", () => {
  for (const view of ["simple", "advanced"] as const) {
    for (const scheme of ["light", "dark"] as const) {
      test(`${view} in ${scheme}: the verdict, the cards, everything, and what is coming`, async ({
        page,
      }, testInfo) => {
        await answerApi(page, { look: "console", troubled: true });
        await page.emulateMedia({ colorScheme: scheme });
        await page.addInitScript((chosen) => localStorage.setItem("veyra.view", chosen), view);
        await page.goto("/");

        await expect(page.getByRole("heading", { level: 1, name: "Two things need you." })).toBeVisible();
        await expect(page.getByText("One is critical and nobody is on it yet.")).toBeVisible();
        await expect(page.getByText(/All 14 reporting · newest data \d+ s ago · 6 agents up/)).toBeVisible();

        const cards = page.getByRole("article");
        await expect(cards).toHaveCount(2);
        await expect(cards.first()).toContainText("Critical");
        await expect(cards.first()).toContainText("Nobody on it");
        await expect(cards.nth(1)).toContainText("Ana is on it");
        await expect(page.getByText("+ 3 more warnings")).toBeVisible();

        const coming = page.getByRole("region", { name: /Coming up/ });
        await expect(coming).toContainText("Disk D: on sql-prod-01");
        // Coming up is below everything.
        const everything = await page.getByRole("heading", { level: 2, name: "Everything" }).boundingBox();
        const comingBox = await coming.boundingBox();
        expect(comingBox?.y ?? 0).toBeGreaterThan(everything?.y ?? 0);

        const since = page.getByRole("region", { name: /Since you looked/ });

        if (view === "advanced") {
          await expect(since).toBeVisible();
          // The burst of the last minutes is one mark with its count, and the newest changes are rows (VEY-235).
          await expect(since.getByRole("button", { name: /^6 changes/ })).toBeVisible();
          await since.getByRole("button", { name: /^6 changes/ }).click();
          await expect(since.getByRole("link", { name: /microsoft-sql-server-vpower-2/ })).toHaveCount(6);
          await since.getByRole("button", { name: "Show the newest" }).click();
          await expect(since.getByRole("link", { name: /nightly-batch went quiet/ })).toHaveCount(0);
          await expect(page.getByRole("button", { name: /Veyra itself/ })).toBeVisible();
        } else {
          await expect(since).toHaveCount(0);
          await expect(page.getByRole("button", { name: /Veyra itself/ })).toHaveCount(0);
        }

        const sideways = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
        expect(sideways).toBe(false);

        await page.screenshot({
          path: testInfo.outputPath(`overview-${view}-${scheme}-${testInfo.project.name}.png`),
          fullPage: true,
        });
      });
    }
  }

  test("the next step opens the fix, and the keyboard reaches it", async ({ page }) => {
    await answerApi(page, { look: "console", troubled: true });
    await page.goto("/");

    const card = page.getByRole("article").first();
    const step = card.locator(".hl-step");
    await step.focus();
    await expect(step).toBeFocused();
    await expect(step).toHaveAttribute("href", "/alerts/alert-log#fix");

    // Beside it, the rule that raised it: Settings opened at just that rule, for an Admin (VEY-235).
    await card.getByRole("link", { name: /^Rule settings/ }).click();
    await expect(page).toHaveURL(/\/settings\?section=Rules&rule=/);
  });
});

test.describe("Problem cards name things as people do (VEY-256)", () => {
  test("a service with a display name is named by it in its card's head, title, and meaning", async ({ page }) => {
    await answerApi(page, { look: "console", troubled: true });
    await page.route("**/api/v1/display-names", (route) =>
      route.fulfill({ json: { items: [{ kind: "service", name: "checkout", displayName: "Checkout API" }] } }),
    );
    await page.goto("/");

    const card = page.getByRole("article").filter({ hasText: "Checkout API" });
    await expect(card.getByRole("link", { name: "Service · Checkout API" })).toBeVisible();
    await expect(card.getByRole("heading", { level: 2 })).toHaveText(/^Checkout API logs /);
    await expect(card).toContainText("Checkout API logs a large share of errors");
    await expect(card).not.toContainText("checkout logs");
  });
});
