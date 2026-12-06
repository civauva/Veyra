import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../api/client";
import { api } from "../api/client";
import type { Session } from "../api/types";
import { SignedIn } from "../test/signedIn";
import { fromMenu } from "../ui/wayBack";
import { JobsScreen } from "./JobsScreen";
import { customerSync, jobList } from "./testJobs";

vi.mock("../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return { ...original, api: { jobs: vi.fn() } };
});

/** A person who chose to open the only item of a list (VEY-202). */
const person: Session = {
  id: "1",
  email: "ana@example.com",
  displayName: "Ana",
  role: "Viewer",
  timeZone: null,
  look: { chosen: null, default: "console", mayChoose: true },
  openOnlyItem: true,
};

/** Where the router is. */
function Address() {
  const location = useLocation();

  return <output data-testid="address">{`${location.pathname}${location.search}`}</output>;
}

/** The jobs list, opened from the menu. */
function openFromMenu() {
  render(
    <SignedIn session={person}>
      <MemoryRouter initialEntries={[{ pathname: "/jobs", search: "?range=6h", state: fromMenu }]}>
        <Routes>
          <Route path="/jobs" element={<JobsScreen />} />
          <Route path="*" element={<Address />} />
        </Routes>
      </MemoryRouter>
    </SignedIn>,
  );
}

beforeEach(() => {
  vi.mocked(api.jobs).mockReset();
});

describe("JobsScreen", () => {
  it("JobsScreen_OneJobFromTheMenu_OpensItKeepingTheRange", async () => {
    vi.mocked(api.jobs).mockResolvedValue({
      ...jobList,
      items: [customerSync],
      figures: { ...jobList.figures, jobs: 1 },
    });
    openFromMenu();

    expect(await screen.findByTestId("address")).toHaveTextContent(
      `/jobs/${encodeURIComponent(customerSync.id)}?range=6h`,
    );
  });

  it("JobsScreen_ThreeJobs_ListsThem", async () => {
    vi.mocked(api.jobs).mockResolvedValue(jobList);
    openFromMenu();

    expect(await screen.findByRole("link", { name: customerSync.name })).toBeVisible();
    expect(screen.queryByTestId("address")).not.toBeInTheDocument();
  });
});
