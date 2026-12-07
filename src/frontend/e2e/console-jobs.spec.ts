import { expect, test, type Page } from "@playwright/test";

import { openCritical } from "../src/alerts/testAlerts";
import { answerApi } from "./api";

/** Whether the page, or any screen's own scrolling area, is wider than the window. */
async function scrollsSideways(page: Page): Promise<boolean> {
  return page.evaluate(
    () =>
      document.documentElement.scrollWidth > window.innerWidth ||
      [...document.querySelectorAll("main")].some((main) => main.scrollWidth > main.clientWidth + 1),
  );
}

test.describe("Console Jobs & pipelines (ADR 0027)", () => {
  test("lists the jobs with the server's figures, failing first, without scrolling sideways", async ({
    page,
  }, testInfo) => {
    await answerApi(page, { look: "console" });
    await page.goto("/jobs");

    const figures = page.getByRole("region", { name: "Figures" });
    await expect(figures).toContainText("Jobs");
    await expect(figures).toContainText("121");
    await expect(figures).toContainText("97.5%");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("3 failed runs");

    const list = page.getByRole("region", { name: "Jobs", exact: true });
    const rows = list.getByRole("row");
    await expect(rows.nth(1)).toContainText("CustomerSync");
    await expect(rows.nth(1)).toContainText("Failed");
    await expect(rows.nth(2)).toContainText("Nightly backup");
    await expect(rows.nth(3)).toContainText("Running");

    if (testInfo.project.name !== "phone") {
      await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: /^Jobs/ })).toHaveAttribute(
        "aria-current",
        "page",
      );
      await expect(list.getByRole("link", { name: "sql-prod-01 server" })).toHaveAttribute(
        "href",
        "/databases/microsoft.sql_server/sql-prod-01/jobs",
      );
      await expect(list.getByRole("img", { name: /Latest 20 runs, oldest first: 1 failed/ })).toBeVisible();
    }

    expect(await scrollsSideways(page)).toBe(false);
  });

  test("sends the search, the status, and the source to the server", async ({ page }) => {
    await answerApi(page, { look: "console" });
    await page.goto("/jobs");
    const list = page.getByRole("region", { name: "Jobs", exact: true });
    await expect(list).toContainText("OrderExport");

    const searched = page.waitForRequest(
      (request) => request.url().includes("/api/v1/jobs?") && new URL(request.url()).searchParams.get("q") === "sync",
    );
    await page.getByRole("searchbox", { name: "Find a job" }).fill("sync");
    await searched;
    await expect(list.getByRole("row")).toHaveCount(2);
    await expect(page).toHaveURL(/[?&]q=sync/);

    const failing = page.waitForRequest((request) => {
      const params = new URL(request.url()).searchParams;

      return (
        request.url().includes("/api/v1/jobs?") && params.get("status") === "failing" && params.get("q") === "sync"
      );
    });
    await page.getByRole("group", { name: "Status" }).getByRole("button", { name: "Failing" }).click();
    await failing;

    await page.getByRole("searchbox", { name: "Find a job" }).fill("");
    const agent = page.waitForRequest((request) => {
      const params = new URL(request.url()).searchParams;

      return request.url().includes("/api/v1/jobs?") && params.get("source") === "sqlagent";
    });
    await page.getByRole("group", { name: "Status" }).getByRole("button", { name: "All" }).click();
    await page.getByRole("group", { name: "Source" }).getByRole("button", { name: "SQL Agent" }).click();
    await agent;
    await expect(list.getByRole("row")).toHaveCount(2);
    await expect(list).toContainText("Nightly backup");
    await expect(
      page.getByRole("group", { name: "Source" }).getByRole("button", { name: "SQL Agent" }),
    ).toHaveAttribute("aria-pressed", "true");
  });

  test("opens a job with its runs, the failed run's steps, its trace, and its logs", async ({ page }) => {
    await answerApi(page, { look: "console" });
    await page.goto("/jobs");

    await page
      .getByRole("region", { name: "Jobs", exact: true })
      .getByRole("link", { name: "CustomerSync", exact: true })
      .click();
    await expect(page).toHaveURL(/\/jobs\/job-customersync/);
    await expect(page.locator(".thing-hero-title")).toContainText("Last run failed");
    await expect(page.getByRole("region", { name: "Figures" })).toContainText("96.8%");
    await expect(page.getByRole("img", { name: /Durations of 96 runs/ })).toBeVisible();
    // Now shows the last run, which failed; the runs are an area of their own.
    await expect(page.locator("#jb-run").getByRole("list", { name: "Steps" })).toContainText("PostgreSQL write");
    await expect(page.getByRole("button", { name: "Pin" })).toBeVisible();

    await page.getByRole("navigation", { name: "Areas" }).getByRole("link", { name: "Runs" }).click();
    await expect(page).toHaveURL(/\/jobs\/job-customersync\/runs/);
    const trail = page.getByRole("navigation", { name: "Where you are" });
    await expect(trail.getByRole("link", { name: "CustomerSync" })).toBeVisible();
    await expect(trail.locator("[aria-current=page]")).toHaveText("Runs");

    const runs = page.getByRole("region", { name: "Runs", exact: true });
    await expect(runs.getByRole("row")).toHaveCount(9);
    await expect(runs.getByRole("row").nth(1)).toHaveAttribute("aria-current", "true");

    const run = page.locator("#jb-run");
    const steps = run.getByRole("list", { name: "Steps" });
    await expect(steps.getByRole("listitem")).toHaveCount(4);
    await expect(steps).toContainText("PostgreSQL write");
    await expect(steps).toContainText("timeout after 30 s");
    await expect(steps).toContainText("did not run");
    await expect(run).toContainText("31,200 of 50,000");
    await expect(run).toContainText("Npgsql.NpgsqlException");
    await expect(run.getByRole("link", { name: "Open the trace →" })).toHaveAttribute(
      "href",
      "/traces/4bf92f3577b34da6a3ce929d0e0e4736",
    );
    const logs = await run.getByRole("link", { name: "Logs around the run →" }).getAttribute("href");
    const params = new URLSearchParams(logs?.split("?")[1]);
    expect(params.get("q")).toBe("service:CustomerSync");
    expect(params.get("from")).toBe("2026-11-26T14:44:00.000Z");

    expect(await scrollsSideways(page)).toBe(false);
  });

  test("picks an older run, whose trace has expired", async ({ page }) => {
    await answerApi(page, { look: "console" });
    await page.goto("/jobs/job-customersync/runs");

    const runs = page.getByRole("region", { name: "Runs", exact: true });
    await runs.getByRole("link").last().click();
    await expect(runs.getByRole("row").last()).toHaveAttribute("aria-current", "true");
    await expect(page).toHaveURL(/[?&]run=run-88/);

    const run = page.locator("#jb-run");
    await expect(run).toContainText("Trace expired");
    await expect(run.getByRole("link", { name: "Open the trace →" })).toHaveCount(0);
    await expect(run.getByRole("list", { name: "Steps" })).toContainText("Publish events");
  });

  test("opens a run from its dot on Now", async ({ page }) => {
    await answerApi(page, { look: "console" });
    await page.goto("/jobs/job-customersync");

    // The keyboard starts at the newest run; Enter opens it in Runs, picked.
    const chart = page.getByRole("application", { name: /^Run durations/ });
    await chart.focus();
    await expect(chart.getByRole("status")).toContainText("Click to open the run");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/jobs\/job-customersync\/runs\?run=4bf92f3577b34da6a3ce929d0e0e4736/);
    await expect(page.getByRole("region", { name: "Runs", exact: true }).getByRole("row").nth(1)).toHaveAttribute(
      "aria-current",
      "true",
    );
  });

  test("shows a SQL Server Agent job with its steps and its server, without a trace", async ({ page }) => {
    await answerApi(page, { look: "console" });
    await page.goto("/jobs/job-nightly-backup");

    await expect(page.getByRole("heading", { level: 1 })).toContainText("Nightly backup");
    await expect(page.getByRole("link", { name: "Open the server's jobs" })).toHaveAttribute(
      "href",
      "/databases/microsoft.sql_server/sql-prod-01/jobs",
    );
    const run = page.locator("#jb-run");
    await expect(run.getByRole("list", { name: "Steps" })).toContainText("Back up databases");
    await expect(run.getByRole("link", { name: "Open the trace →" })).toHaveCount(0);
    await expect(run.getByRole("link", { name: "Logs around the run →" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Open in Logs" })).toHaveCount(0);
  });

  test("says when the server knows no such job", async ({ page }) => {
    await answerApi(page, { look: "console" });
    await page.goto("/jobs/job-gone");

    await expect(page.getByText("Veyra knows no such job.")).toBeVisible();
  });

  test("opens a job from the Overview's pipeline executions", async ({ page }) => {
    await answerApi(page, { look: "console" });
    await page.goto("/");

    await page
      .getByRole("region", { name: "Pipeline executions" })
      .getByRole("link", { name: "CustomerSync", exact: true })
      .click();
    await expect(page).toHaveURL(/\/jobs\/job-customersync/);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("CustomerSync");
  });
});

test.describe("Jobs in the Forecast look (ADR 0027)", () => {
  test("lists the jobs plainly and opens one with its runs", async ({ page }) => {
    await answerApi(page, { look: "forecast" });
    await page.goto("/jobs");

    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Jobs and pipelines");
    const searched = page.waitForRequest(
      (request) => request.url().includes("/api/v1/jobs?") && new URL(request.url()).searchParams.get("q") === "backup",
    );
    await page.getByRole("searchbox", { name: "Find a job" }).fill("backup");
    await searched;
    await page.getByRole("link", { name: "Nightly backup" }).click();

    await expect(page).toHaveURL(/\/jobs\/job-nightly-backup/);
    await expect(
      page.getByText("Back up databases succeeded → Verify backups succeeded", { exact: false }),
    ).toBeVisible();
    expect(await scrollsSideways(page)).toBe(false);
  });

  test("lists the failing jobs from the Failed figure (VEY-82)", async ({ page }) => {
    await answerApi(page, { look: "console" });
    await page.goto("/jobs");
    const figures = page.getByRole("region", { name: "Figures" });

    const asked = page.waitForRequest(
      (request) => request.url().includes("/api/v1/jobs?") && request.url().includes("status=failing"),
    );
    await figures.getByRole("button", { name: "Failed", exact: true }).click();
    await asked;
    await expect(page).toHaveURL(/status=failing/);
  });
});

test.describe("A failed job's alert (ADR 0059)", () => {
  for (const theme of ["light", "dark"] as const) {
    test(`shows the warning on the job's Now and lights its Runs, ${theme}`, async ({ page }, testInfo) => {
      await page.emulateMedia({ colorScheme: theme });
      await answerApi(page, { look: "console" });
      const asked = page.waitForRequest((request) => {
        const params = new URL(request.url()).searchParams;

        return (
          request.url().includes("/api/v1/alerts?") &&
          params.get("block") === "CustomerSync" &&
          params.get("part") === "CustomerSync" &&
          params.get("environment") === "production"
        );
      });
      await page.goto("/jobs/job-customersync");
      await asked;

      // The row says a warning needs the person, and the alert itself is the first thing on Now.
      await expect(page.getByRole("link", { name: "1 warning needs you" })).toBeVisible();
      const status = page.getByRole("status").filter({ hasText: "job CustomerSync failed" });
      await expect(status).toContainText("CustomerSync: job CustomerSync failed.");
      await expect(status.getByRole("link", { name: "Alert details" })).toHaveAttribute(
        "href",
        "/alerts/0193a2b4-0000-7000-8000-000000000301",
      );
      await expect(
        page.getByRole("navigation", { name: "Areas" }).getByRole("link", { name: /^Runs/ }),
      ).toHaveAccessibleDescription(/1 open alert/);
      expect(await scrollsSideways(page)).toBe(false);

      await page.screenshot({ path: testInfo.outputPath(`job-failed-${theme}.png`), animations: "disabled" });
    });
  }

  test("says nothing of alerts on a job without one", async ({ page }) => {
    await answerApi(page, { look: "console" });
    await page.goto("/jobs/job-orderexport");

    await expect(page.getByRole("heading", { level: 1 })).toContainText("OrderExport");
    await expect(page.getByText("Nothing needs you")).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: "failed" })).toHaveCount(0);
  });

  test("explains the rule for the job and how to fix it", async ({ page }) => {
    await answerApi(page, { look: "console" });
    await page.goto("/alerts/rules/job-failed?kind=service&name=CustomerSync&part=CustomerSync");

    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Failed job");
    await expect(page.getByText(/The latest finished run of job CustomerSync of CustomerSync failed/)).toBeVisible();
    await expect(page.getByRole("region", { name: /How to fix/ })).toContainText(
      "The alert closes when a later run succeeds.",
    );
    expect(await scrollsSideways(page)).toBe(false);
  });

  test("leads from the alert to the job's runs", async ({ page }) => {
    await answerApi(page, {
      look: "console",
      alert: {
        ...openCritical,
        rule: "job-failed",
        severity: "Warning",
        worst: "Warning",
        block: { kind: "service", name: "CustomerSync", part: "CustomerSync", id: "service:production/CustomerSync" },
        value: 1,
        peak: 1,
        threshold: 1,
        warningThreshold: 1,
        criticalThreshold: null,
        clearThreshold: 1,
        windowSeconds: 86_400,
        jobId: "job-customersync",
      },
    });
    await page.goto("/alerts/0193a2b4-0000-7000-8000-000000000301");

    await expect(page.getByRole("heading", { level: 1 })).toContainText("Job CustomerSync failed");
    await page.getByRole("link", { name: "Open the job CustomerSync" }).click();
    await expect(page).toHaveURL(/\/jobs\/job-customersync\/runs/);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("CustomerSync");
    const areas = page.getByRole("navigation", { name: "Areas" });
    await expect(areas.getByRole("link", { name: /^Runs/ })).toHaveAttribute("aria-current", "page");
  });
});
