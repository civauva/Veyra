import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../api/client";
import { api } from "../api/client";
import { SignedIn } from "../test/signedIn";
import { expectNoDeadMarks } from "../ui/instruments";
import { adminAccess, sessionWith } from "../users/testAccess";
import { JobScreen } from "./JobScreen";
import { customerSyncDetails } from "./testJobs";

vi.mock("../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return {
    ...original,
    api: {
      job: vi.fn(),
      thingSummary: vi.fn(() => Promise.reject(new Error("No summary in this test."))),
    },
  };
});

/** The address the router is at, for a test to read after a mark opens. */
function Where() {
  const location = useLocation();

  return <p data-testid="address">{`${location.pathname}${location.search}${location.hash}`}</p>;
}

function renderAt(path: string) {
  return render(
    <SignedIn session={sessionWith("Viewer", { ...adminAccess, isAdmin: false })}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/jobs/:id/:area?" element={<JobScreen />} />
        </Routes>
        <Where />
      </MemoryRouter>
    </SignedIn>,
  );
}

beforeEach(() => {
  localStorage.clear();
  vi.mocked(api.job).mockResolvedValue(customerSyncDetails);
});

describe("JobScreen", () => {
  it("JobScreen_RunDot_PointsAtTheRunInTheList", async () => {
    const user = userEvent.setup();
    const { container } = renderAt("/jobs/job-customersync?range=24h");

    const chart = await screen.findByRole("application", { name: /^Run durations/ });
    expectNoDeadMarks(container);

    await user.click(
      within(chart)
        .getAllByRole("link", { name: /Click to open the run$/ })
        .at(-1) as HTMLElement,
    );
    expect(screen.getByTestId("address")).toHaveTextContent(
      "/jobs/job-customersync/runs?range=24h#run-4bf92f3577b34da6a3ce929d0e0e4736",
    );

    const runs = await screen.findByRole("list", { name: "Runs" });
    expect(within(runs).getAllByRole("listitem")[0]).toHaveAttribute("id", "run-4bf92f3577b34da6a3ce929d0e0e4736");
  });
});
