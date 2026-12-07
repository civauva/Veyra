import { expect, test, type Page } from "@playwright/test";

import { emailServer, weekendTeam } from "../src/notifications/testChannels";
import { shopCheck } from "../src/uptime/testUptime";
import { answerApi } from "./api";

/** Whether the page, or any screen's own scrolling area, is wider than the window. */
async function scrollsSideways(page: Page): Promise<boolean> {
  return page.evaluate(
    () =>
      document.documentElement.scrollWidth > window.innerWidth ||
      [...document.querySelectorAll("main")].some((main) => main.scrollWidth > main.clientWidth + 1),
  );
}

test.describe("Who hears a channel (ADR 0065)", () => {
  for (const scheme of ["light", "dark"] as const) {
    test(`picks a team, areas, and quiet hours from the keyboard, in the ${scheme} theme`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await answerApi(page);
      await page.goto("/notifications");

      // The people who asked for their own emails are counted, not listed.
      await expect(page.getByText("3 people get their own emails")).toBeVisible();

      await page.getByRole("button", { name: "+ Add channel" }).click();
      const panel = page.getByRole("dialog", { name: "Add a channel" });
      await panel.getByLabel("Name").fill("DBA night");
      await panel.getByLabel("URL").fill("https://hooks.example.com/dba");

      // For: everyone until a team is picked, from the teams.
      const audience = panel.getByRole("combobox", { name: "For" });
      await expect(audience).toHaveValue("");
      await audience.selectOption({ label: "DBA" });

      // Areas: none ticked means all; Space ticks the focused one.
      await expect(panel.getByText("None ticked means every area.")).toBeVisible();
      await panel.getByRole("checkbox", { name: "Databases" }).focus();
      await page.keyboard.press("Space");
      // A pointer ticks one by its pill.
      await panel.locator("label", { hasText: "Jobs" }).click();
      await expect(panel.getByRole("checkbox", { name: "Jobs" })).toBeChecked();
      await expect(panel.getByText("Only these areas.")).toBeVisible();

      // Quiet hours: the night and weekends, in the browser's zone, until changed.
      await panel.getByRole("checkbox", { name: "Quiet hours" }).focus();
      await page.keyboard.press("Space");
      await expect(panel.getByLabel("From")).toHaveValue("22:00");
      await expect(panel.getByLabel("Until")).toHaveValue("07:00");
      await expect(panel.getByLabel("Time zone")).toHaveValue("UTC");
      await panel.getByLabel("Time zone").fill("Europe/Berlin");
      await panel.getByRole("button", { name: "What Quiet hours means" }).click();
      await expect(page.getByRole("tooltip")).toContainText("Criticals always come at once");
      await page.keyboard.press("Escape");

      expect(await scrollsSideways(page)).toBe(false);
      const panelBox = await panel.boundingBox();
      const quietBox = await panel.getByLabel("Time zone").boundingBox();
      expect((quietBox?.x ?? 0) + (quietBox?.width ?? 0)).toBeLessThanOrEqual(
        (panelBox?.x ?? 0) + (panelBox?.width ?? 0) + 1,
      );

      const saved = page.waitForRequest(
        (request) => request.url().endsWith("/api/v1/notification-channels") && request.method() === "POST",
      );
      await panel.getByRole("button", { name: "Save channel" }).click();
      expect((await saved).postDataJSON()).toMatchObject({
        audience: { team: "team-dba" },
        areas: ["Databases", "Jobs"],
        quietHours: { from: "22:00", until: "07:00", timeZone: "Europe/Berlin", weekends: true },
      });
      await expect(panel).toBeHidden();

      const card = page.getByRole("article", { name: "DBA night" });
      await expect(card).toContainText("For DBA · Databases, Jobs · quiet 22:00–07:00 Europe/Berlin and weekends");
    });
  }

  test("warns on the card of a channel whose team was deleted, and offers the teams left", async ({ page }) => {
    await answerApi(page);
    // The DBA team was deleted: the server still names its ID, but no name.
    await page.route("**/api/v1/notification-channels", (route) =>
      route.request().method() === "GET"
        ? route.fulfill({
            json: {
              emailServer,
              channels: [{ ...weekendTeam, audience: { team: "team-gone" }, teamName: null }],
              personalChannels: 0,
            },
          })
        : route.fallback(),
    );
    await page.goto("/notifications");

    const card = page.getByRole("article", { name: "Weekend team" });
    await expect(card).toContainText("Its team was deleted, so it hears nothing until a team is picked.");
    await expect(card).toContainText("For a deleted team · Databases, Jobs");
    await expect(page.getByText("Nobody gets their own emails yet")).toBeVisible();

    await card.getByRole("button", { name: "Edit" }).click();
    const panel = page.getByRole("dialog", { name: "Change Weekend team" });
    const audience = panel.getByRole("combobox", { name: "For" });
    await expect(audience).toHaveValue("team-gone");
    await expect(panel.getByRole("option", { name: "A deleted team: pick another" })).toBeDisabled();
    await audience.selectOption({ label: "Support" });
    await expect(audience).toHaveValue("team-support");
  });
});

test.describe("My notifications (ADR 0065)", () => {
  for (const scheme of ["light", "dark"] as const) {
    test(`keeps the person's own emails and lists what they follow, in the ${scheme} theme`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await answerApi(page, {
        follows: [
          { kind: "service", environment: "production", name: "payments-gateway", title: "payments-gateway" },
          { kind: "host", environment: "", name: "web-01", title: "web-01" },
          {
            kind: "check",
            environment: "production",
            name: "0195a000-0000-7000-8000-000000000001",
            title: "Shop",
          },
        ],
      });
      await page.goto("/account#my-notifications");

      const panel = page.getByRole("region", { name: "My notifications" });
      // The address's anchor brings it into view and focuses it.
      await expect(panel).toBeInViewport();
      await expect(panel).toBeFocused();

      const email = panel.getByRole("switch", { name: "Email me at lena.hoffmann@example.com" });
      await expect(email).toHaveAttribute("aria-checked", "false");
      await email.focus();
      await page.keyboard.press("Enter");
      await expect(email).toHaveAttribute("aria-checked", "true");
      await panel.getByRole("radio", { name: "Everything my teams see" }).check();
      await panel.getByRole("checkbox", { name: "Warning" }).uncheck();
      await expect(panel.getByText("Quiet hours are in UTC, until you pick your time zone under Times.")).toBeVisible();

      for (const part of ["My notifications", "Email me", "About", "Levels", "Quiet hours", "What you follow"]) {
        await expect(panel.getByRole("button", { name: `What ${part} means` })).toBeVisible();
      }

      const saved = page.waitForRequest(
        (request) => request.url().endsWith("/api/v1/account/notifications") && request.method() === "PUT",
      );
      await panel.getByRole("button", { name: "Save notifications" }).click();
      expect((await saved).postDataJSON()).toEqual({
        enabled: true,
        about: "Everything",
        sendCritical: true,
        sendWarning: false,
        sendResolved: true,
        quietHours: { from: "22:00", until: "07:00", weekends: true },
      });
      await expect(panel.getByRole("status")).toHaveText("Saved.");

      const follows = panel.getByRole("list", { name: "What you follow" });
      await expect(follows.getByRole("listitem")).toHaveCount(3);
      // An uptime check is listed by its name, not the id in its address.
      await expect(follows.getByRole("link", { name: /^Shop/ })).toHaveAttribute(
        "href",
        "/checks/0195a000-0000-7000-8000-000000000001",
      );
      await follows.getByRole("button", { name: "Unfollow web-01" }).click();
      await expect(follows.getByRole("listitem")).toHaveCount(2);
      expect(await scrollsSideways(page)).toBe(false);

      await follows.getByRole("link", { name: /payments-gateway/ }).click();
      await expect(page).toHaveURL(/\/services\/payments-gateway\?environment=production/);
      await expect(page.getByRole("button", { name: "Following" })).toHaveAttribute("aria-pressed", "true");
    });
  }

  test("says how to follow when nothing is followed", async ({ page }) => {
    await answerApi(page);
    await page.goto("/account");

    const panel = page.getByRole("region", { name: "My notifications" });
    await expect(panel.getByText(/You follow nothing yet, so no email comes\./)).toBeVisible();
    await expect(panel.getByText(/press Follow in its row/)).toBeVisible();
  });
});

test.describe("Follow a thing (ADR 0065)", () => {
  const things = [
    { kind: "service", path: "/services/payments-gateway?environment=production", heading: "payments-gateway" },
    { kind: "host", path: "/hosts/web-01", heading: "web-01" },
    { kind: "database server", path: "/databases/microsoft.sql_server/sql-prod-01", heading: "sql-prod-01" },
    { kind: "container", path: "/containers/web-01/shop-worker", heading: "shop-worker" },
    { kind: "uptime check", path: `/checks/${shopCheck.id}`, heading: "Shop" },
  ];

  for (const thing of things) {
    test(`follows a ${thing.kind} from its row and back`, async ({ page }) => {
      await answerApi(page);
      await page.goto(thing.path);

      await expect(page.getByRole("heading", { level: 1, name: thing.heading })).toBeVisible();
      const follow = page.getByRole("button", { name: "Follow", exact: true });
      await expect(follow).toHaveAttribute("aria-pressed", "false");
      await expect(follow).toHaveAttribute("title", /email about it if My notifications is on/);

      const kept = page.waitForRequest(
        (request) => request.url().includes("/api/v1/account/follows/") && request.method() === "PUT",
      );
      await follow.focus();
      await page.keyboard.press("Enter");
      await kept;
      const following = page.getByRole("button", { name: "Following" });
      await expect(following).toHaveAttribute("aria-pressed", "true");
      expect(await scrollsSideways(page)).toBe(false);

      await following.click();
      await expect(page.getByRole("button", { name: "Follow", exact: true })).toHaveAttribute("aria-pressed", "false");
    });
  }

  for (const scheme of ["light", "dark"] as const) {
    test(`leads from Follow to My notifications, in the ${scheme} theme`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await answerApi(page);
      await page.goto("/hosts/web-01");

      await page.getByRole("button", { name: "Follow", exact: true }).click();
      const note = page.getByRole("status").filter({ hasText: "decides whether email comes" });
      await expect(note).toBeVisible();
      await note.getByRole("link", { name: "My notifications" }).click();

      await expect(page).toHaveURL(/\/account#my-notifications/);
      const panel = page.getByRole("region", { name: "My notifications" });
      await expect(panel).toBeInViewport();
      await expect(
        panel.getByRole("list", { name: "What you follow" }).getByRole("link", { name: /web-01/ }),
      ).toBeVisible();
    });
  }
});
