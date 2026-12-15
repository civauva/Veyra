import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../../../api/client";
import { api } from "../../../api/client";
import { customerSync, jobList } from "../../../jobs/testJobs";
import { inSimple } from "../../../test/simpleView";
import { ConsoleJobs } from "./ConsoleJobs";

vi.mock("../../../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return { ...original, api: { jobs: vi.fn() } };
});

/** The list as the server answers a request for the failing jobs: the figures over every job, the failing one. */
const failing = { ...jobList, items: [customerSync] };

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <ConsoleJobs />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.mocked(api.jobs).mockResolvedValue(failing);
});

afterEach(() => {
  localStorage.clear();
});

describe("ConsoleJobs (VEY-242)", () => {
  it("ConsoleJobs_Simple_AsksForTheFailingJobsAndSaysHowManyMoreAreFine", async () => {
    localStorage.setItem("veyra.view", "simple");
    const { container } = renderAt("/jobs");

    const list = await screen.findByRole("region", { name: "Jobs that need you" });
    expect(await within(list).findByText(/^2 more are fine/)).toBeVisible();
    expect(within(list).getByRole("link", { name: "CustomerSync" })).toBeVisible();
    expect(vi.mocked(api.jobs).mock.calls[0]?.[0].status).toBe("failing");
    expect(inSimple(container).figures.length).toBeLessThanOrEqual(4);
  });

  it("ConsoleJobs_ShowThemAll_SwitchesToAdvancedAndAsksForEveryJob", async () => {
    localStorage.setItem("veyra.view", "simple");
    renderAt("/jobs");

    await userEvent.click(await screen.findByRole("button", { name: "Show them all" }));

    await waitFor(() => expect(vi.mocked(api.jobs).mock.calls.at(-1)?.[0].status).toBe("all"));
    expect(localStorage.getItem("veyra.view")).toBe("advanced");
  });

  it("ConsoleJobs_Advanced_AsksForEveryJobWithoutTheLine", async () => {
    localStorage.setItem("veyra.view", "advanced");
    vi.mocked(api.jobs).mockResolvedValue(jobList);
    renderAt("/jobs");

    expect(await screen.findByRole("region", { name: "Jobs" })).toBeInTheDocument();
    expect(vi.mocked(api.jobs).mock.calls[0]?.[0].status).toBe("all");
    expect(screen.queryByText(/more are fine/)).not.toBeInTheDocument();
  });
});
