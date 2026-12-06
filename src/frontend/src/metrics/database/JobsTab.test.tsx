import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../../api/client";
import { api } from "../../api/client";
import { expectNoDeadMarks } from "../../ui/instruments";
import { JobsTab } from "./JobsTab";
import { jobsSimpleView, jobsView } from "./testDatabase";

vi.mock("../../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return { ...original, api: { databaseJobs: vi.fn() } };
});

/** Shows the address, so a test can see what a row put into it. */
function Address() {
  const location = useLocation();

  const pairs = [...new URLSearchParams(location.search)].map(([key, value]) => `${key}=${value}`);

  return <output aria-label="Address">{pairs.join("&")}</output>;
}

/** Renders the tab for the SQL Server of the fixtures at an address of its Jobs area. */
function renderTab(advanced: boolean, address = "/?range=6h") {
  return render(
    <MemoryRouter initialEntries={[address]}>
      <JobsTab engine="microsoft.sql_server" server="sql-prod-01" advanced={advanced} />
      <Address />
    </MemoryRouter>,
  );
}

const backup = "Nightly full backup - shop";

beforeEach(() => {
  vi.mocked(api.databaseJobs).mockImplementation((_engine, _server, _system, simple) =>
    Promise.resolve(simple ? jobsSimpleView : jobsView),
  );
});

describe("JobsTab", () => {
  it("lists the jobs that need a look, each leading to the job and to how to fix it", async () => {
    const { container } = renderTab(false);

    const jobs = await screen.findByRole("table", { name: "SQL Agent jobs" });
    expect(within(jobs).getByRole("link", { name: backup })).toHaveAttribute(
      "href",
      `/jobs?${new URLSearchParams({ source: "sqlagent", q: backup, range: "6h" }).toString()}`,
    );
    expect(jobs).toHaveTextContent("failed");
    expect(within(jobs).getByRole("link", { name: /How to fix it/ })).toBeVisible();
    expectNoDeadMarks(container);
  });

  it("opens a job's runs and a run's steps on the page in the Advanced view, kept in the address", async () => {
    const user = userEvent.setup();
    const { container } = renderTab(true);

    const jobs = await screen.findByRole("table", { name: "SQL Agent jobs" });
    expect(jobs).toHaveTextContent("Index maintenance");
    await user.click(within(jobs).getByRole("link", { name: backup }));

    expect(screen.getByRole("status", { name: "Address" })).toHaveTextContent(`job=${backup}`);
    const runs = screen.getByRole("table", { name: "Runs of the last week" });
    await user.click(within(runs).getAllByRole("link")[0] as HTMLElement);

    expect(screen.getByRole("status", { name: "Address" })).toHaveTextContent("run=2026-11-10T01:00:00Z");
    const steps = screen.getByRole("table", { name: /^Steps of the run/ });
    expect(steps).toHaveTextContent("Back up shop");
    expect(steps).toHaveTextContent("Operating system error 112: disk full.");
    expect(screen.getByRole("link", { name: /Open in Jobs & pipelines/ })).toBeVisible();
    expectNoDeadMarks(container);
  });

  it("opens the job and run the address names", async () => {
    renderTab(true, `/?range=6h&job=${encodeURIComponent(backup)}&run=2026-11-10T01%3A00%3A00Z`);

    expect(await screen.findByRole("table", { name: /^Steps of the run/ })).toHaveTextContent("disk full");
    expect(
      within(screen.getByRole("table", { name: "SQL Agent jobs" }))
        .getByRole("link", { name: backup })
        .closest("tr"),
    ).toHaveAttribute("aria-current", "true");
  });
});
