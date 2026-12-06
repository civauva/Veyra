import { expect, test, type Page } from "@playwright/test";

import { answerApi } from "./api";

/** Whether the page is wider than the window. */
async function scrollsSideways(page: Page): Promise<boolean> {
  return page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
}

/** The menu's entries, opening the drawer first on a phone. */
async function menuEntries(page: Page, phone: boolean): Promise<string[]> {
  if (phone) {
    await page.getByRole("button", { name: "Menu" }).click();
  }

  const menu = page.getByRole("navigation", { name: "Main" });
  await expect(menu.getByRole("link").first()).toBeVisible();

  return (await menu.locator(".cn-item .cn-label").allTextContents()).map((text) => text.trim());
}

test.describe("Teams and access (VEY-134, ADR 0047)", () => {
  test("changes a team's area and sees it in the Teams list", async ({ page }) => {
    await answerApi(page);
    await page.goto("/users");

    await page.getByRole("tab", { name: /^Teams/ }).click();
    await expect(page).toHaveURL(/section=teams/);
    const payments = page.getByRole("row", { name: /^Payments/ });
    await expect(payments).toContainText("10 areas");
    await expect(payments).toContainText("1 can edit");
    expect(await scrollsSideways(page)).toBe(false);

    // The server enforces block scope and sensitive data (VEY-134 part 3), so the list and the editor show both.
    // On a phone the rows stand as cards without their headings, so the heading is looked for in the page.
    await expect(page.locator("th", { hasText: "Sensitive" })).toHaveCount(1);
    await payments.getByRole("link", { name: "Payments" }).click();
    await expect(page).toHaveURL(/\/users\/teams\/team-payments/);
    const databases = page.getByRole("radiogroup", { name: "Databases" });
    await expect(databases.getByRole("radio", { name: "View" })).toBeChecked();
    await expect(page.getByRole("group", { name: "Environments" })).toHaveCount(1);
    await expect(page.getByRole("region", { name: "Sensitive data" })).toBeVisible();
    await expect(page.getByRole("switch", { name: /Show SQL statement text/ })).toBeVisible();
    await expect(page.getByRole("list", { name: "Systems and blocks" })).toContainText("Billing system");
    expect(await scrollsSideways(page)).toBe(false);

    await databases.getByText("Edit", { exact: true }).click();
    const bar = page.getByRole("region", { name: "1 unsaved change" });
    await expect(bar).toContainText("Databases: Edit");
    expect(await scrollsSideways(page)).toBe(false);

    await bar.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("region", { name: /unsaved/ })).toHaveCount(0);
    await expect(databases.getByRole("radio", { name: "Edit" })).toBeChecked();

    await page.getByRole("link", { name: "Back to teams" }).click();
    await expect(page.getByRole("row", { name: /^Payments/ })).toContainText("2 can edit");
  });

  test("shows a person's effective access with the teams that give it", async ({ page }) => {
    await answerApi(page);
    await page.goto("/users/people/marco");

    const areas = page.getByRole("region", { name: /^Effective access/ });
    await expect(areas.getByRole("row", { name: /^Databases/ })).toContainText("Edit");
    await expect(areas.getByRole("row", { name: /^Data flow/ })).toContainText("no team gives it");
    await expect(page.getByRole("region", { name: "Scope" })).toContainText("DBA, Payments");
    // The server enforces block scope and sensitive data (VEY-134 part 3), so both show with the teams that give them.
    await expect(page.getByRole("region", { name: "Sensitive data" })).toContainText("SQL statement text");
    await expect(page.getByRole("region", { name: "Scope" })).toContainText("sql-01");
    expect(await scrollsSideways(page)).toBe(false);
  });

  test("views Veyra as a person, read only, and exits back to them", async ({ page }, testInfo) => {
    const phone = testInfo.project.name === "phone";
    await answerApi(page);
    await page.goto("/users/people/marco");

    await page.getByRole("button", { name: "View as Marco" }).click();
    const banner = page.getByRole("region", { name: "Preview" });
    await expect(banner).toContainText("Viewing as Marco Rossi");
    expect(await scrollsSideways(page)).toBe(false);

    // Marco's teams open the monitoring areas, nothing of Settings.
    const entries = await menuEntries(page, phone);
    expect(entries).toContain("Explore");
    expect(entries).toContain("Databases");
    expect(entries).not.toContain("Users");
    expect(entries).not.toContain("Settings");

    if (phone) {
      await page.getByRole("button", { name: "Close the menu" }).click();
    }

    await banner.getByRole("button", { name: /Exit preview/ }).click();
    await expect(page).toHaveURL(/\/users\/people\/marco$/);
    await expect(page.getByRole("region", { name: "Preview" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "View as Marco" })).toBeVisible();
  });

  test("a person with a few areas sees only those in the menu, and no view toggle", async ({ page }, testInfo) => {
    const phone = testInfo.project.name === "phone";
    await answerApi(page, { as: "limited" });
    await page.goto("/");

    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    // Incidents, Issues, and Alerts are the Overview's tabs, Logs is Explore (ADR 0058).
    expect(await menuEntries(page, phone)).toEqual(["Overview", "Explore"]);
    // Support keeps Ana to the Simple view: the toggle is not there.
    await expect(page.getByRole("button", { name: /^(Simple|Advanced) view$/ })).toHaveCount(0);
    await expect(page.getByRole("group", { name: "View" })).toHaveCount(0);
    expect(await scrollsSideways(page)).toBe(false);

    // An area her teams do not open cannot be opened by its address either.
    const home = /:\d+\/(\?[^/]*)?$/;
    await page.goto("/users");
    await expect(page).toHaveURL(home);
    await page.goto("/explore/traces");
    await expect(page).toHaveURL(home);
  });

  test("a person who may only view Settings reads every value and can change none", async ({ page }) => {
    await answerApi(page, { as: "settings-viewer" });
    await page.goto("/settings");

    await expect(page.getByRole("note")).toHaveText("Only Admins change these settings.");
    const keep = page.getByRole("textbox", { name: "Logs, Keep" });
    await expect(keep).toHaveValue("14");
    await expect(keep).toBeDisabled();
    await expect(page.getByRole("button", { name: "Export" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Import" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Save/ })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Clear all telemetry" })).toHaveCount(0);
    expect(await scrollsSideways(page)).toBe(false);
  });

  test("a person whose teams hide log bodies sees them hidden and cannot search their text", async ({ page }) => {
    await answerApi(page, { as: "hidden" });
    await page.goto("/explore/logs");

    // Console's query bar keeps its terms, but says the words of the message are not searched.
    // The lines show in Simple and Advanced alike, their messages hidden.
    await expect(page.locator(".cn-events-table").getByText("hidden for your teams").first()).toBeVisible();
    await expect(page.getByText("Your teams hide log message bodies, so searching their text is off.")).toBeVisible();
    await expect(page.getByRole("button", { name: "+ Attribute" })).toHaveCount(0);
    expect(await scrollsSideways(page)).toBe(false);
  });

  test("Forecast's message search is off for a person whose teams hide log bodies", async ({ page }) => {
    await answerApi(page, { as: "hidden", look: "forecast" });
    await page.goto("/explore/logs");
    await expect(page.locator(".log-message").first()).toHaveText("hidden for your teams");
    const search = page.getByRole("searchbox", { name: "Search messages" });
    await expect(search).toBeDisabled();
    await expect(search).toHaveAccessibleDescription(
      "Your teams hide log message bodies, so searching their text is off.",
    );
    expect(await scrollsSideways(page)).toBe(false);
  });

  test("a preview saves no log view", async ({ page }) => {
    await answerApi(page);
    await page.goto("/users/people/marco");
    await page.getByRole("button", { name: "View as Marco" }).click();
    await expect(page.getByRole("region", { name: "Preview" })).toBeVisible();

    await page.goto("/explore/logs");
    await expect(page.getByRole("button", { name: /^View:/ })).toBeVisible();
    await expect(page.getByRole("button", { name: "Save view" })).toHaveCount(0);
  });
});
