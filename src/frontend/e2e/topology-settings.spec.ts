import { expect, test, type Page } from "@playwright/test";

import { answerApi } from "./api";

/** Whether the page scrolls sideways, which no screen may. */
async function scrollsSideways(page: Page) {
  return page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
}

test.describe("Settings → Topology (ADR 0046)", () => {
  test("adds and renames systems, puts a block in one, and saves for everyone", async ({ page }) => {
    await answerApi(page, { look: "console" });
    await page.goto("/settings?section=Topology");

    const topology = page.getByRole("region", { name: "Topology", exact: true });
    await expect(topology.getByRole("textbox", { name: "Name of Shop" })).toBeVisible();
    expect(await scrollsSideways(page)).toBe(false);

    await topology.getByRole("textbox", { name: "New system's name" }).fill("Infrastructure");
    await topology.getByRole("button", { name: "Add system" }).click();
    const billing = topology.getByRole("textbox", { name: "Name of Billing" });
    await billing.fill("Payments");
    await billing.press("Tab");
    // What is drawn by hand is on the topology maps (ADR 0078): no Connections here.
    await expect(topology.getByRole("tab", { name: /^Connections/ })).toHaveCount(0);
    await topology.getByRole("tab", { name: /^Blocks/ }).click();
    await topology.getByRole("combobox", { name: "Block to put in a system" }).selectOption({ index: 1 });
    await topology.getByRole("combobox", { name: "Its system" }).selectOption({ label: "Infrastructure" });
    await topology.getByRole("button", { name: "Put it in" }).click();
    await expect(topology.getByText("Unsaved changes")).toBeVisible();
    await topology.getByRole("button", { name: "Save for everyone" }).click();

    await expect(topology.getByText("No changes")).toBeVisible();
    await page.reload();
    await topology.getByRole("tab", { name: /^Systems/ }).click();
    await expect(topology.getByRole("textbox", { name: "Name of Payments" })).toBeVisible();
    await expect(topology.getByRole("textbox", { name: "Name of Infrastructure" })).toBeVisible();
    expect(await scrollsSideways(page)).toBe(false);
  });

  test("searches on the server", async ({ page }) => {
    const asked: string[] = [];
    page.on("request", (request) => {
      if (request.url().includes("/api/v1/topology/catalog?")) {
        asked.push(request.url());
      }
    });
    await answerApi(page, { look: "console" });
    await page.goto("/settings?section=Topology");
    const topology = page.getByRole("region", { name: "Topology", exact: true });
    await expect(topology.getByRole("textbox", { name: "Name of Shop" })).toBeVisible();

    await topology.getByRole("searchbox", { name: "Search the topology" }).fill("bill");

    await expect(topology.getByRole("textbox", { name: "Name of Shop" })).toHaveCount(0);
    await expect(topology.getByRole("textbox", { name: "Name of Billing" })).toBeVisible();
    expect(asked.some((url) => new URL(url).searchParams.get("search") === "bill")).toBe(true);
  });
});
