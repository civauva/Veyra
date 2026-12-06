import { expect, test } from "@playwright/test";

import { incidentContext } from "../src/incidents/testIncidents";
import { answerApi } from "./api";

test.describe("Console Incidents (VEY-76)", () => {
  test("lists the incidents, open first, and opens one", async ({ page }) => {
    await answerApi(page, { look: "console" });
    await page.goto("/incidents");

    const list = page.getByRole("region", { name: "Incidents", exact: true });
    await expect(list).toContainText("INC-42");
    await expect(list).toContainText("INC-39");
    // Incidents is a tab of the Overview (ADR 0058), shown at every size.
    await expect(
      page.getByRole("navigation", { name: "Overview" }).getByRole("link", { name: "Incidents" }),
    ).toHaveAttribute("aria-current", "page");

    await list.getByRole("link", { name: "CustomerSync error rate 8.4%" }).click();
    await expect(page).toHaveURL(/\/incidents\/inc-42/);
    // Its row, as a thing's (ADR 0058): its name, how long it is open, and its effect.
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("CustomerSync error rate 8.4%");
    await expect(page.getByText(/^Open · /)).toBeVisible();
  });

  test("shows every part of the reference in Advanced, without scrolling sideways", async ({ page }) => {
    await answerApi(page, { look: "console" });
    await page.goto("/incidents/inc-42");

    // Now in Advanced adds the reference's parts below the sentence, the chart, and how it spreads (ADR 0058).
    await expect(page.getByRole("region", { name: "pg-01 is the likely cause" })).toBeVisible();

    for (const panel of ["Execution path", "Correlated logs", "Investigation context"]) {
      await expect(page.getByRole("region", { name: panel })).toBeVisible();
    }

    await expect(page.getByRole("region", { name: "Execution path" })).toContainText("PostgreSQL write");
    await expect(page.getByRole("region", { name: "Execution path" })).toContainText("Npgsql.NpgsqlException");
    await expect(page.getByRole("region", { name: "Error rate, CustomerSync" })).toBeVisible();
    await expect(page.getByRole("region", { name: "Investigation context" })).toContainText("docker-02");
    await expect(page.getByRole("link", { name: "Runbook: error rate ›" })).toHaveAttribute(
      "href",
      "https://wiki.example.com/runbooks/error-rate",
    );

    let sideways = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(sideways).toBe(false);

    // Timeline holds every moment: the alerts, the notifications, and the signals around them.
    await page.getByRole("navigation", { name: "In the incident" }).getByRole("link", { name: "Timeline" }).click();
    await expect(page).toHaveURL(/\/incidents\/inc-42\/timeline/);
    await expect(page.getByRole("region", { name: "Incident timeline" })).toContainText("Notification sent");
    await expect(page.getByRole("region", { name: "Incident timeline" })).toContainText("First error");

    sideways = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(sideways).toBe(false);
  });

  test("keeps a long execution path readable, each step in its own box (VEY-178)", async ({ page }) => {
    await answerApi(page, { look: "console" });
    // A trace's critical path as long as a real one: two failed steps with a long exception, then many statements.
    const deadlock =
      "Die Transaktion (Prozess-ID 73) befand sich auf Sperre Ressourcen aufgrund eines anderen Prozesses in einer " +
      "Deadlocksituation und wurde als Deadlockopfer ausgewählt. Führen Sie die Transaktion erneut aus.";
    const steps = [
      { name: "Import ControllingBookingJobStep", status: "error", durationMs: 6000, detail: deadlock },
      { name: "ControllingBookingJobStep", status: "error", durationMs: 6000, detail: deadlock },
      ...Array.from({ length: 18 }, (_, index) => ({
        name: `${["SELECT", "INSERT", "UPDATE", "DELETE"][index % 4]} [b].[Id], [b].[Amount] FROM [dbo].[Booking] AS [b]`,
        status: "ok",
        durationMs: index * 13,
        detail: null,
      })),
    ].map((step) => ({ ...step, service: "vpower2-api" }));
    await page.route(
      (url) => url.pathname.startsWith("/api/v1/incidents/") && url.pathname.endsWith("/context"),
      (route) =>
        route.fulfill({
          json: { ...incidentContext, executionPath: { ...incidentContext.executionPath, steps } },
        }),
    );
    await page.goto("/incidents/inc-42");

    const path = page.getByRole("region", { name: "Execution path" });
    await expect(path.getByRole("listitem")).toHaveCount(20);

    const faults = await path.getByRole("list").evaluate((list) => {
      const boxes = [...list.children].map((item) => item.getBoundingClientRect());
      const spills = [...list.querySelectorAll("li > *")].filter((part) => {
        const own = part.getBoundingClientRect();
        const box = (part.parentElement ?? part).getBoundingClientRect();
        // Text cut short with an ellipsis is fine; text running out of its part is not.
        const shows = getComputedStyle(part).overflowX === "visible";

        return (
          own.left < box.left - 1 || own.right > box.right + 1 || (shows && part.scrollWidth > part.clientWidth + 1)
        );
      });
      const overlaps = boxes.filter((box, index) =>
        boxes.some(
          (other, at) =>
            at !== index &&
            box.left < other.right - 1 &&
            other.left < box.right - 1 &&
            box.top < other.bottom - 1 &&
            other.top < box.bottom - 1,
        ),
      );

      return { spills: spills.map((part) => part.textContent?.slice(0, 40)), overlaps: overlaps.length };
    });
    expect(faults).toEqual({ spills: [], overlaps: 0 });
    await expect(path).toContainText("Import ControllingBookingJobStep");

    const sideways = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(sideways).toBe(false);
  });

  test("acknowledges the incident and shows who did", async ({ page }) => {
    await answerApi(page, { look: "console" });
    await page.goto("/incidents/inc-42");

    const saved = page.waitForRequest(
      (request) => request.url().endsWith("/incidents/inc-42/acknowledge") && request.method() === "POST",
    );
    await page.getByRole("button", { name: "Acknowledge" }).click();
    await saved;
    await expect(page.getByText(/^Acknowledged · /)).toBeVisible();
    await expect(page.getByText("Acknowledged by Lena Admin")).toBeVisible();
  });

  test("opens the correlated logs in the Log explorer with the server's query", async ({ page }) => {
    await answerApi(page, { look: "console" });
    await page.goto("/incidents/inc-42");

    await page.getByRole("link", { name: "Open in Logs →" }).click();
    await expect(page).toHaveURL(/\/explore\/logs\?q=service%3ACustomerSync/);
  });
});
