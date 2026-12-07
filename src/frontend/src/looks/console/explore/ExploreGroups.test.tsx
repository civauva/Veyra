import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../../../api/client";
import { api, ApiError } from "../../../api/client";
import type { OverviewLayout } from "../../../api/types";
import {
  elapsedGroups,
  elapsedQuery,
  elapsedStage,
  tenantGroups,
  tenantQuery,
  tenantStage,
} from "../../../logs/testGroups";
import { expectNoDeadMarks } from "../../../ui/instruments";
import { ExploreGroups, groupSentence } from "./ExploreGroups";

vi.mock("../../../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return { ...original, api: { logGroups: vi.fn(), overviewLayout: vi.fn(), saveOverviewLayout: vi.fn() } };
});

/** A board with room for one more tile. */
const layout: OverviewLayout = { tiles: [{ tile: "figures", size: "full" }], source: "own", catalog: [], most: 24 };

/** Renders the groups of a query in Explore's Logs tab, over a fixed range. */
function renderGroups(query: string, stage = tenantStage) {
  const address = `/explore/logs?${new URLSearchParams({
    q: query,
    from: "2026-12-03T08:00:00Z",
    to: "2026-12-03T10:00:00Z",
  }).toString()}`;

  return render(
    <MemoryRouter initialEntries={[address]}>
      <ExploreGroups stage={stage} />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.mocked(api.logGroups).mockResolvedValue(tenantGroups);
  vi.mocked(api.overviewLayout).mockResolvedValue(layout);
  vi.mocked(api.saveOverviewLayout).mockResolvedValue(layout);
});

afterEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
});

describe("ExploreGroups", () => {
  it("ExploreGroups_Simple_NamesTheLargestFourEachLeadingToItsLines", async () => {
    localStorage.setItem("veyra.view", "simple");
    const { container } = renderGroups(tenantQuery);

    expect(await screen.findByText(/acme has the most lines, 600 of 1,000/)).toBeVisible();

    const bars = screen.getByRole("group", { name: /The largest groups by Tenant/ });

    expect(within(bars).getAllByRole("listitem")).toHaveLength(4);
    expect(within(bars).getByRole("link", { name: /^acme: 600/ })).toHaveAttribute(
      "href",
      expect.stringContaining(new URLSearchParams({ q: "service:orders AND Tenant:acme" }).toString()),
    );
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Every group →" })).toBeVisible();
    expect(api.logGroups).toHaveBeenCalledWith(expect.any(URLSearchParams), expect.anything());

    const asked = vi.mocked(api.logGroups).mock.calls[0]?.[0];

    expect(asked?.get("q")).toBe(tenantQuery);
    expect(asked?.get("simple")).toBe("true");
    expectNoDeadMarks(container);
  });

  it("ExploreGroups_Advanced_ListsEveryGroupWithItsShareAndTheRest", async () => {
    localStorage.setItem("veyra.view", "advanced");
    renderGroups(tenantQuery);

    const table = await screen.findByRole("table");
    const rows = within(table).getAllByRole("row");

    // The heading, five groups, and the rest.
    expect(rows).toHaveLength(7);
    expect(rows[1]).toHaveTextContent("acme");
    expect(rows[1]).toHaveTextContent("60%");
    expect(rows[6]).toHaveTextContent("The rest");
    expect(within(rows[1] as HTMLElement).getByRole("link", { name: /acme/ })).toHaveAttribute(
      "href",
      expect.stringContaining("Tenant%3Aacme"),
    );
    expect(screen.getByText("The 20 largest groups; the others are summed as the rest.")).toBeVisible();
    expect(screen.getByText(/from the counts/)).toBeVisible();
  });

  it("ExploreGroups_Measure_ShowsEachGroupsFiguresAndNoLinkForAMissingEnvironment", async () => {
    localStorage.setItem("veyra.view", "advanced");
    vi.mocked(api.logGroups).mockResolvedValue(elapsedGroups);
    renderGroups(elapsedQuery, elapsedStage);

    const table = await screen.findByRole("table");

    expect(within(table).getByRole("columnheader", { name: /p95/ })).toBeVisible();
    expect(within(table).getByText("No environment")).toBeVisible();
    expect(within(table).queryByRole("link", { name: /No environment/ })).not.toBeInTheDocument();
    expect(screen.getByText(/with a p95 of Elapsed of 420/)).toBeVisible();
    expect(screen.getByText(/read from the lines/)).toBeVisible();
  });

  it("ExploreGroups_Refused_SaysWhyAndHowToNarrowIt", async () => {
    vi.mocked(api.logGroups).mockRejectedValue(
      new ApiError(422, "Too many lines.", {
        title: "Veyra does not count these lines by Tenant over this range.",
        hints: ["Narrow the range to a day at most."],
        rangeSeconds: 86400,
      }),
    );
    renderGroups(tenantQuery);

    expect(await screen.findByText("The count was refused, so nothing was read.")).toBeVisible();
    expect(screen.getByText("Veyra does not count these lines by Tenant over this range.")).toBeVisible();
    expect(screen.getByText("Narrow the range to a day at most.")).toBeVisible();
  });

  it("ExploreGroups_Pin_AddsTheQueryToTheOverviewOnce", async () => {
    localStorage.setItem("veyra.view", "advanced");
    renderGroups(tenantQuery);

    await userEvent.click(await screen.findByRole("button", { name: "Pin to Overview" }));

    expect(await screen.findByRole("link", { name: "Pinned to your Overview →" })).toHaveAttribute("href", "/");
    expect(api.saveOverviewLayout).toHaveBeenCalledWith([
      ...layout.tiles,
      { tile: "logGroups", size: "medium", query: tenantQuery },
    ]);
  });

  it("ExploreGroups_PinTwice_SaysItIsPinnedAlready", async () => {
    localStorage.setItem("veyra.view", "advanced");
    vi.mocked(api.overviewLayout).mockResolvedValue({
      ...layout,
      tiles: [...layout.tiles, { tile: "logGroups", size: "medium", query: tenantQuery }],
    });
    renderGroups(tenantQuery);

    await userEvent.click(await screen.findByRole("button", { name: "Pin to Overview" }));

    expect(await screen.findByRole("link", { name: "On your Overview already →" })).toBeVisible();
    await waitFor(() => expect(api.saveOverviewLayout).not.toHaveBeenCalled());
  });
});

describe("groupSentence", () => {
  it("groupSentence_NoLines_SaysNothingMatches", () => {
    expect(groupSentence({ ...tenantGroups, groups: [], rest: null, total: 0 }, "in the last hour")).toBe(
      "No line matches this query in the last hour.",
    );
  });

  it("groupSentence_MeasureWithoutFields_GivesTheFigureOverEveryLine", () => {
    const stage = { ...elapsedStage, groupBy: [] };
    const [production] = elapsedGroups.groups;

    if (!production) {
      throw new Error("The fixture has no group.");
    }

    const groups = { ...elapsedGroups, stage, groups: [{ ...production, values: [] }] };

    expect(groupSentence(groups, "in the last hour")).toBe("The p95 of Elapsed is 420 over 80 lines in the last hour.");
  });
});
