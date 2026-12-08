import { expect, test } from "@playwright/test";

import { answerApi } from "./api";

const server = "/databases/microsoft.sql_server/sql-prod-01";

test.describe("The Assistant (ADR 0070)", () => {
  test("explains a SQL Server from its figures, marks its parts on request, and closes with Esc", async ({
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
      await expect(panel).toContainText("Is sql-prod-01 coping, and is its data safe?");
      await expect(panel.getByRole("link", { name: /checkout-api/ })).toHaveAttribute("href", "/services/checkout-api");
      await expect(panel.getByRole("button", { name: /Instance CPU/ })).toContainText("3a");

      await panel.getByRole("button", { name: "Show me on the page" }).click();
      const first = page.getByRole("button", { name: /What part 1 says/ });
      await expect(first).toBeVisible();
      await expect(
        page.getByRole("region", { name: "Figures", exact: true }).getByText("3a", { exact: true }),
      ).toBeVisible();

      await first.click();
      await expect(page.getByRole("note")).toContainText("1 of 4");

      const sideways = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
      expect(sideways).toBe(false);
      await page.screenshot({ path: testInfo.outputPath(`assistant-${view}-${scheme}.png`) });

      await panel.getByRole("button", { name: "Hide the numbers on the page" }).focus();
      await page.keyboard.press("Escape");
      await expect(panel).toBeHidden();
      await expect(icon).toBeFocused();
      await expect(page.getByRole("button", { name: /What part 1 says/ })).toHaveCount(0);
    }
  });

  test("opens with the key A and stays open on the next page until closed", async ({ page }) => {
    await answerApi(page, { look: "console" });
    await page.goto(server);
    await expect(page.getByRole("heading", { level: 1, name: /sql-prod-01/ })).toBeVisible();

    await page.keyboard.press("a");
    const panel = page.getByRole("complementary", { name: "Assistant" });
    await expect(panel).toBeVisible();

    await page.goto("/alerts");
    await expect(panel).toContainText("does not explain this page yet");
  });
});

test.describe("The Assistant on more pages (ADR 0070)", () => {
  for (const [name, path, question] of [
    ["the Overview", "/", /what needs you/i],
    ["a service", "/services/payments-gateway?environment=production", "Is payments-gateway answering well?"],
    ["a host", "/hosts/web-01", "Is web-01 healthy, and does it have room?"],
  ] as const) {
    test(`explains ${name} and walks through the parts it shows`, async ({ page }) => {
      await answerApi(page, { look: "console" });
      await page.goto(path);

      await page.getByRole("button", { name: "Assistant", exact: true }).click();
      const panel = page.getByRole("complementary", { name: "Assistant" });
      await expect(panel).toContainText(question);
      await expect(panel.getByRole("region", { name: "In short" })).toBeVisible();

      await panel.getByRole("button", { name: "Show me on the page" }).click();
      await panel.getByRole("button", { name: "Walk me through it" }).click();
      const note = page.getByRole("note");
      await expect(note).toBeVisible();

      // Every part on the page has its note, to the last one.
      for (let step = 0; step < 8 && (await note.getByRole("button", { name: /Next/ }).count()) > 0; step += 1) {
        await note.getByRole("button", { name: /Next/ }).click();
        await expect(note).toBeVisible();
      }
      await expect(note.getByRole("button", { name: "Done" })).toBeVisible();

      const sideways = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
      expect(sideways).toBe(false);
    });
  }
});
