import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router";
import { describe, expect, it } from "vitest";

import type { JobRun } from "../api/types";
import { expectNoDeadMarks } from "../ui/instruments";
import { RunDots, runDotsOf } from "./RunDots";
import { customerSyncDetails, orderExportDetails } from "./testJobs";

/** The address the router is at, for a test to read after a dot opens. */
function Where() {
  const location = useLocation();

  return <p data-testid="address">{`${location.pathname}${location.search}${location.hash}`}</p>;
}

/** Draws CustomerSync's runs as Console picks them, with the address it was opened at. */
function draw(path: string, pickedBy: "param" | "anchor" = "param") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <RunDots details={customerSyncDetails} base="/jobs/job-customersync" pickedBy={pickedBy} />
      <Where />
    </MemoryRouter>,
  );
}

describe("RunDots", () => {
  it("runDotsOf_Durations_AreDotsTonedByHowTheyEnded", () => {
    const { dots, line } = runDotsOf(customerSyncDetails);

    expect(dots).toHaveLength(96);
    expect(dots.filter((dot) => dot.tone === "failed")).toHaveLength(3);
    expect(dots[0]?.value).toBe(52_000);
    expect(line).toEqual({ value: 62_000, label: "median" });
  });

  it("runDotsOf_LongerThanP95_IsSlowAndARunningOneIsAsLongAsSoFar", () => {
    const slow = {
      ...customerSyncDetails,
      durations: [{ at: customerSyncDetails.from, seconds: 90, status: "succeeded" as const }],
    };
    expect(runDotsOf(slow).dots[0]?.tone).toBe("slow");

    const running = runDotsOf(orderExportDetails).dots.at(-1);
    expect(running?.detail).toBe("Still running");
    expect(running?.value).toBeGreaterThan(0);
  });

  it("RunDots_ListedRun_OpensItInTheRunsArea", () => {
    const { container } = draw("/jobs/job-customersync?range=24h&environment=production");

    const chart = screen.getByRole("application", { name: /^Run durations/ });
    expect(screen.getByRole("img", { name: /^Durations of 96 runs: median 1 min 2 s/ })).toBeInTheDocument();
    expectNoDeadMarks(container);

    // The keyboard starts at the newest run, the one that failed at 14:45.
    fireEvent.focus(chart);
    expect(screen.getByRole("status")).toHaveTextContent("Click to open the run · Enter opens");
    fireEvent.keyDown(chart, { key: "Enter" });

    expect(screen.getByTestId("address")).toHaveTextContent(
      "/jobs/job-customersync/runs?run=4bf92f3577b34da6a3ce929d0e0e4736&range=24h&environment=production#jb-run",
    );
  });

  it("RunDots_AnchorPick_PointsAtTheRunInTheList", () => {
    draw("/jobs/job-customersync", "anchor");

    const chart = screen.getByRole("application", { name: /^Run durations/ });
    fireEvent.focus(chart);
    fireEvent.keyDown(chart, { key: "ArrowLeft" });
    fireEvent.keyDown(chart, { key: "Enter" });

    expect(screen.getByTestId("address")).toHaveTextContent("/jobs/job-customersync/runs#run-run-94");
  });

  it("RunDots_RunOlderThanTheList_OpensTheRunsOfItsOwnSecond", () => {
    draw("/jobs/job-customersync?range=24h&environment=production");

    const chart = screen.getByRole("application", { name: /^Run durations/ });
    fireEvent.focus(chart);
    // Nine to the left of the newest is the run of 12:30, older than the eight runs listed.
    for (let step = 0; step < 9; step += 1) {
      fireEvent.keyDown(chart, { key: "ArrowLeft" });
    }
    fireEvent.keyDown(chart, { key: "Enter" });

    expect(screen.getByTestId("address")).toHaveTextContent(
      "/jobs/job-customersync/runs?from=2026-11-26T12%3A30%3A00.000Z&to=2026-11-26T12%3A30%3A01.000Z&environment=production",
    );
  });
  it("RunDots_RunsInTheSameMillisecond_EachOpenItsOwnRun", () => {
    // Two runs of a job started at once, as two schedules of one job can.
    const [first, second] = customerSyncDetails.runs;
    const at = customerSyncDetails.durations.at(-1)?.at ?? "";
    const twins = {
      ...customerSyncDetails,
      runs: [
        { ...(first as JobRun), startedAt: at },
        { ...(second as JobRun), startedAt: at },
      ],
      durations: [
        { at, seconds: 40, status: "succeeded" as const },
        { at, seconds: 80, status: "succeeded" as const },
      ],
    };

    expect(runDotsOf(twins).dots.map((dot) => dot.id)).toEqual([first?.runId, second?.runId]);

    render(
      <MemoryRouter initialEntries={["/jobs/job-customersync"]}>
        <RunDots details={twins} base="/jobs/job-customersync" pickedBy="param" />
        <Where />
      </MemoryRouter>,
    );
    const chart = screen.getByRole("application", { name: /^Run durations/ });
    fireEvent.click(chart.querySelectorAll("[data-mark=dot]")[1] as Element);

    expect(screen.getByTestId("address")).toHaveTextContent(
      `/jobs/job-customersync/runs?run=${second?.runId ?? ""}#jb-run`,
    );
  });
});
