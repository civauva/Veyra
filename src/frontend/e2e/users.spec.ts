import { expect, test, type Page } from "@playwright/test";

import { answerApi } from "./api";
import { onDesktop } from "./sizes";

/** Whether the page is wider than the window. */
async function scrollsSideways(page: Page): Promise<boolean> {
  return page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
}

test.describe("Users", () => {
  test("asks the server for a person's sign-in days on the viewer's calendar", async ({ page }) => {
    // The server counts the sign-ins per day in the zone the viewer sees times in (VEY-68).
    await answerApi(page, { look: "forecast" });
    const detail = page.waitForRequest((request) => {
      const url = new URL(request.url());

      return url.pathname.startsWith("/api/v1/users/") && (url.searchParams.get("timeZone") ?? "").length > 0;
    });
    await page.goto("/users");

    await page.getByRole("button", { name: /Tom Okafor/ }).click();
    await detail;
    await expect(page.getByRole("region", { name: "Tom Okafor" })).toBeVisible();
  });

  test("asks the server for the people of the search and the chip", async ({ page }) => {
    // The server filters and counts the people (VEY-67), so each choice must reach it.
    await answerApi(page, { look: "forecast" });
    const asked = (name: string, value: string) =>
      page.waitForRequest((request) => {
        const url = new URL(request.url());

        return url.pathname === "/api/v1/users" && url.searchParams.get(name) === value;
      });
    await page.goto("/users");
    await expect(page.getByRole("list", { name: "People" })).toBeVisible();

    const search = asked("search", "tom");
    await page.getByRole("searchbox", { name: "Find a person" }).fill("tom");
    await search;

    const show = asked("show", "locked");
    await page.getByRole("radiogroup", { name: "Show" }).getByText("Locked").click();
    await show;
  });

  test("lays the badges out and opens a person beside them or as a sheet", async ({ page }, testInfo) => {
    await answerApi(page, { look: "forecast" });
    await page.goto("/users");

    const badges = page.getByRole("list", { name: "People" }).getByRole("listitem");
    await expect(badges).toHaveCount(8);
    expect(await scrollsSideways(page)).toBe(false);

    await page.getByRole("button", { name: /Tom Okafor/ }).click();
    const panel = page.getByRole("region", { name: "Tom Okafor" });
    await expect(panel).toBeVisible();
    expect(await scrollsSideways(page)).toBe(false);

    const grid = await page.getByRole("list", { name: "People" }).boundingBox();
    const box = await panel.boundingBox();

    if (onDesktop(testInfo)) {
      // Beside the grid.
      expect(box?.x ?? 0).toBeGreaterThan((grid?.x ?? 0) + (grid?.width ?? 0) - 1);
    } else {
      // Over the grid, as a sheet, closed with its button.
      expect(await panel.evaluate((element) => getComputedStyle(element).position)).toBe("fixed");
      await panel.getByRole("button", { name: "Close" }).click();
      await expect(panel).toBeHidden();
    }
  });

  test("opens a person with the keyboard", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === "phone", "Phones have no keyboard to tab with.");
    await answerApi(page, { look: "forecast" });
    await page.goto("/users");

    const badge = page.getByRole("button", { name: /Tom Okafor/ });
    await badge.focus();
    await page.keyboard.press("Enter");
    const panel = page.getByRole("region", { name: "Tom Okafor" });
    await panel.getByRole("tab", { name: /Sign-ins/ }).click();

    await expect(panel.getByText("Address not seen before")).toBeVisible();
  });

  test("adds a user from the side panel", async ({ page }) => {
    await answerApi(page, { look: "forecast" });
    await page.goto("/users");

    await page.getByRole("button", { name: "+ Add user" }).click();
    const drawer = page.getByRole("dialog", { name: "Add a user" });

    await expect(drawer.getByRole("group", { name: "First password" })).toBeVisible();
    expect(await scrollsSideways(page)).toBe(false);
    await page.keyboard.press("Escape");
    await expect(drawer).toBeHidden();
  });
});

test.describe("Account", () => {
  test("shows the account without sideways scrolling, in the dark theme too", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await answerApi(page, { look: "forecast" });
    await page.goto("/account");

    await expect(page.getByRole("heading", { level: 1, name: "Your account" })).toBeVisible();
    await expect(page.getByRole("region", { name: "Two-factor sign-in" })).toContainText("9 of 10 recovery codes");
    expect(await scrollsSideways(page)).toBe(false);

    const panel = page.getByRole("region", { name: "Recent sign-ins" });
    expect(await panel.evaluate((element) => getComputedStyle(element).backgroundColor)).toBe("rgba(16, 24, 51, 0.78)");
  });

  test("is reached from the person at the foot of the sidebar", async ({ page }, testInfo) => {
    await answerApi(page, { look: "forecast" });
    await page.goto("/");

    if (testInfo.project.name === "phone") {
      await page.getByRole("button", { name: "Menu" }).click();
    }

    await page.getByRole("button", { name: /Ana/ }).click();
    await page.getByRole("dialog", { name: "Account" }).getByRole("link", { name: "Your account" }).click();

    await expect(page.getByRole("heading", { level: 1, name: "Your account" })).toBeVisible();
  });
});

test.describe("Times in the person's zone (VEY-22)", () => {
  // A browser in Berlin, with no zone picked on the account yet.
  test.use({ timezoneId: "Europe/Berlin" });

  test("shows times in the browser's zone, with UTC one click away", async ({ page }, testInfo) => {
    await answerApi(page, { look: "forecast" });
    await page.goto("/explore/logs");
    // Phones show records as cards without the column heads, so the zone is checked on the frame there.
    const phone = testInfo.project.name === "phone";
    await expect(page.locator(".shell")).toHaveAttribute("data-zone", "Europe/Berlin");

    if (!phone) {
      await expect(page.getByText("Time (CET)")).toBeVisible();
    }

    if (phone) {
      await page.getByRole("button", { name: "Menu" }).click();
    }

    await page.getByRole("button", { name: /Ana/ }).click();
    await page.getByRole("group", { name: "Times" }).getByRole("button", { name: "UTC" }).click();
    await page.keyboard.press("Escape");

    await expect(page.locator(".shell")).toHaveAttribute("data-zone", "UTC");

    if (!phone) {
      await expect(page.getByText("Time (UTC)")).toBeVisible();
    }
  });

  test("picks a zone on the Account page without sideways scrolling", async ({ page }) => {
    await answerApi(page, { look: "forecast" });
    await page.goto("/account");

    const times = page.getByRole("region", { name: "Times" });
    await expect(times).toContainText("Veyra uses your browser's zone, Europe/Berlin");
    await times.getByRole("combobox", { name: "Time zone" }).fill("Asia/Tokyo");
    await times.getByRole("button", { name: "Save" }).click();

    await expect(times.getByRole("status")).toHaveText("Saved. Times show in Asia/Tokyo.");
    expect(await scrollsSideways(page)).toBe(false);
  });
});

test.describe("Signing in with a code", () => {
  test("asks for the code after the password", async ({ page }, testInfo) => {
    await answerApi(page, { look: "forecast", signIn: "code" });
    await page.goto("/");

    await page.getByLabel("Email").fill("ana@example.com");
    await page.getByLabel("Password", { exact: true }).fill("correct horse battery");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("heading", { name: "Enter your code" })).toBeVisible();
    expect(await scrollsSideways(page)).toBe(false);
    await page.getByLabel("Code from the app").fill("482093");
    await page.getByRole("button", { name: "Sign in" }).click();

    // On phones the navigation waits in the closed drawer.
    await expect(
      testInfo.project.name === "phone"
        ? page.getByRole("button", { name: "Menu" })
        : page.getByRole("navigation", { name: "Main" }),
    ).toBeVisible();
  });
});
