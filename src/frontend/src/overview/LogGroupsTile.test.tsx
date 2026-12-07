import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../api/client";
import { api } from "../api/client";
import { tenantGroups, tenantQuery } from "../logs/testGroups";
import { expectNoDeadMarks } from "../ui/instruments";
import { LogGroupsTile } from "./LogGroupsTile";

vi.mock("../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return { ...original, api: { logGroups: vi.fn() } };
});

/** Renders the tile pinned with the tenant query. */
function renderTile() {
  return render(
    <MemoryRouter initialEntries={["/?range=24h"]}>
      <LogGroupsTile query={tenantQuery} reading="test" />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.mocked(api.logGroups).mockResolvedValue(tenantGroups);
});

afterEach(() => {
  vi.clearAllMocks();
});

describe("LogGroupsTile", () => {
  it("LogGroupsTile_Grouping_DrawsTheLargestFourEachLegendEntryLeadingToItsLines", async () => {
    const { container } = renderTile();

    const tile = await screen.findByRole("region", { name: /Log lines by Tenant/ });

    expect(within(tile).getAllByRole("link", { name: /^(acme|globex|initech|umbrella|hooli) / })).toHaveLength(4);
    expect(within(tile).getByRole("link", { name: /^acme / })).toHaveAttribute(
      "href",
      expect.stringContaining(new URLSearchParams({ q: "service:orders AND Tenant:acme" }).toString()),
    );
    expect(within(tile).getByText("service:orders")).toBeVisible();
    expect(vi.mocked(api.logGroups).mock.calls[0]?.[0].get("q")).toBe(tenantQuery);
    expectNoDeadMarks(container);
  });

  it("LogGroupsTile_Refused_LeadsToExploreForWhy", async () => {
    vi.mocked(api.logGroups).mockRejectedValue(new Error("Refused"));
    renderTile();

    expect(await screen.findByText(/could not be counted over this range/)).toBeVisible();
    expect(screen.getByRole("link", { name: "Every group in Explore →" })).toHaveAttribute(
      "href",
      expect.stringContaining("/explore/logs?"),
    );
  });
});
