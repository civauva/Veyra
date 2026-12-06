import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../../../api/client";
import { api } from "../../../api/client";
import { durations, tracesPage } from "../../../traces/testTraces";
import { ConsoleTraces } from "./ConsoleTraces";

vi.mock("../../../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return {
    ...original,
    api: { listTraces: vi.fn(), traceDurations: vi.fn(), traceServices: vi.fn(), traceSummary: vi.fn() },
  };
});

const summary = { traces: 18_402, previousTraces: 17_360, failed: 3, slow: 920, p50Ms: 62, p95Ms: 214, services: 9 };

/** Says where the router is. */
function Where() {
  const location = useLocation();

  return <output aria-label="Address">{`${location.pathname}${location.search}`}</output>;
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/traces" element={<ConsoleTraces />} />
        <Route path="/traces/:traceId" element={<p>One trace</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  localStorage.setItem("veyra.view", "advanced");
  vi.mocked(api.listTraces).mockResolvedValue(tracesPage);
  vi.mocked(api.traceDurations).mockResolvedValue(durations);
  vi.mocked(api.traceSummary).mockResolvedValue(summary);
  vi.mocked(api.traceServices).mockResolvedValue([
    { service: "checkout-web", traces: 96, p95Ms: 41_200, failed: 8 },
    { service: "orders-api", traces: 4210, p95Ms: 1120, failed: 2 },
  ]);
});

describe("ConsoleTraces", () => {
  it("ConsoleTraces_Opened_AsksForWorstFirstAndShowsTheServersFigures", async () => {
    renderAt("/traces");

    const figures = await screen.findByRole("region", { name: "Figures" });

    expect(await within(figures).findByText("18,402")).toBeVisible();
    expect(within(figures).getByText("↑ 6% vs the period before")).toBeVisible();
    expect(within(figures).getByText("· 0.02%")).toBeVisible();
    expect(within(figures).getByText("920")).toBeVisible();
    expect(within(figures).getByText("p95 214 ms over the range")).toBeVisible();
    expect(within(figures).getByText("62 ms")).toBeVisible();
    expect(vi.mocked(api.listTraces).mock.calls[0]?.[0].get("order")).toBe("worst");
    expect(vi.mocked(api.traceServices).mock.calls[0]?.[0].get("order")).toBe("slowest");
    expect(screen.getByRole("heading", { name: /Traces/, level: 1 })).toHaveTextContent("3 failed · 920 slow");
  });

  it("ConsoleTraces_ServiceClicked_FiltersTheListByIt", async () => {
    const user = userEvent.setup();
    renderAt("/traces");

    const services = await screen.findByRole("region", { name: "Slowest services" });
    await user.click(await within(services).findByRole("button", { name: "checkout-web" }));

    await waitFor(() =>
      expect(vi.mocked(api.listTraces).mock.lastCall?.[0].getAll("service")).toEqual(["checkout-web"]),
    );
    expect(within(services).getByText("8.33%")).toBeVisible();
  });

  it("ConsoleTraces_OrderAndShowChosen_AreSentToTheServer", async () => {
    const user = userEvent.setup();
    renderAt("/traces");

    await screen.findByRole("region", { name: "Figures" });
    await user.selectOptions(screen.getByRole("combobox", { name: "Order" }), "newest");
    await waitFor(() => expect(vi.mocked(api.listTraces).mock.lastCall?.[0].has("order")).toBe(false));

    await user.selectOptions(screen.getByRole("combobox", { name: "Show" }), "failed-slow");
    await waitFor(() => expect(vi.mocked(api.listTraces).mock.lastCall?.[0].get("failed")).toBe("true"));
    expect(vi.mocked(api.listTraces).mock.lastCall?.[0].get("slow")).toBe("true");
  });

  it("ConsoleTraces_List_ShowsEachTraceWithItsStatus", async () => {
    renderAt("/traces");

    const table = await screen.findByRole("table", { name: "Traces" });

    expect(await within(table).findByRole("link", { name: "POST /api/checkout" })).toHaveAttribute(
      "href",
      `/traces/${tracesPage.items[0]?.traceId}?at=${encodeURIComponent("2026-11-09T12:00:00.000Z")}`,
    );
    expect(within(table).getByText("Failed")).toBeVisible();
    expect(within(table).getByText("OK")).toBeVisible();
    expect(screen.getByText("2 of 18,402")).toBeVisible();

    // The start names its day, since a long range or Worst first mixes days (VEY-164); hovering says it in full.
    const start = within(table).getAllByText(/^Nov 9 (2026 )?12:00:00$/)[0];
    expect(start).toBeVisible();
    expect(start).toHaveAttribute("title", "2026-11-09 12:00:00.000 UTC");
  });

  it("ConsoleTraces_TraceIdPasted_OpensIt", async () => {
    const user = userEvent.setup();
    renderAt("/traces");

    await user.type(
      await screen.findByRole("searchbox", { name: "Operation, or paste a trace ID" }),
      "5B8EFFF798038103D269B633813FC60C{Enter}",
    );

    expect(await screen.findByText("One trace")).toBeVisible();
  });

  it("ConsoleTraces_HeaderClicked_SortsOnTheServerBothWaysAndMarksTheColumn", async () => {
    const user = userEvent.setup();
    renderAt("/traces");

    const table = await screen.findByRole("table", { name: "Traces" });
    const status = within(table).getByRole("columnheader", { name: /Status/ });
    expect(status).toHaveAttribute("aria-sort", "descending");

    await user.click(within(table).getByRole("button", { name: "Sort by duration" }));
    await waitFor(() => expect(vi.mocked(api.listTraces).mock.lastCall?.[0].get("order")).toBe("-duration"));
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Order" })).toHaveDisplayValue("Slowest first"));

    const duration = within(await screen.findByRole("table", { name: "Traces" })).getByRole("columnheader", {
      name: /Duration/,
    });
    expect(duration).toHaveAttribute("aria-sort", "descending");
    await user.click(within(duration).getByRole("button", { name: "Sort by duration" }));

    await waitFor(() => expect(vi.mocked(api.listTraces).mock.lastCall?.[0].get("order")).toBe("duration"));
    expect(
      within(await screen.findByRole("table", { name: "Traces" })).getByRole("columnheader", { name: /Duration/ }),
    ).toHaveAttribute("aria-sort", "ascending");
  });

  it("ConsoleTraces_SpanCountFilteredInItsHeader_IsSentAndShownAsAChipToo", async () => {
    const user = userEvent.setup();
    renderAt("/traces");

    const table = await screen.findByRole("table", { name: "Traces" });
    await user.click(within(table).getByRole("button", { name: "Filter spans" }));
    const dialog = screen.getByRole("dialog", { name: "Filter spans" });
    await user.type(within(dialog).getByRole("spinbutton", { name: "At least" }), "100");
    await user.click(within(dialog).getByRole("button", { name: "Apply" }));

    await waitFor(() => expect(vi.mocked(api.listTraces).mock.lastCall?.[0].get("minSpans")).toBe("100"));
    expect(vi.mocked(api.traceSummary).mock.lastCall?.[0].get("minSpans")).toBe("100");
    expect(screen.queryByRole("dialog", { name: "Filter spans" })).toBeNull();

    const filtered = within(await screen.findByRole("table", { name: "Traces" })).getByRole("button", {
      name: "Filter spans",
    });
    expect(filtered).toHaveAttribute("aria-pressed", "true");

    const chips = screen.getByRole("group", { name: "Filters" });
    await user.click(within(chips).getByRole("button", { name: "Remove the span count filter" }));
    await waitFor(() => expect(vi.mocked(api.listTraces).mock.lastCall?.[0].has("minSpans")).toBe(false));
  });

  it("ConsoleTraces_StatusFilteredToOk_AsksForTracesNeitherFailedNorSlow", async () => {
    const user = userEvent.setup();
    renderAt("/traces");

    const table = await screen.findByRole("table", { name: "Traces" });
    await user.click(within(table).getByRole("button", { name: "Filter status" }));
    const dialog = screen.getByRole("dialog", { name: "Filter status" });
    await user.selectOptions(within(dialog).getByRole("combobox", { name: "Show" }), "ok");
    await user.click(within(dialog).getByRole("button", { name: "Apply" }));

    await waitFor(() => expect(vi.mocked(api.listTraces).mock.lastCall?.[0].get("ok")).toBe("true"));
  });

  it("ConsoleTraces_HeaderFilterEscaped_ClosesAndGivesTheFocusBack", async () => {
    const user = userEvent.setup();
    renderAt("/traces");

    const table = await screen.findByRole("table", { name: "Traces" });
    const button = within(table).getByRole("button", { name: "Filter operation" });
    await user.click(button);
    expect(screen.getByRole("dialog", { name: "Filter operation" })).toBeVisible();

    await user.keyboard("{Escape}");

    expect(screen.queryByRole("dialog", { name: "Filter operation" })).toBeNull();
    expect(button).toHaveFocus();
  });

  it("ConsoleTraces_NothingMatchesAHeaderFilter_KeepsTheHeadingsToChangeIt", async () => {
    const user = userEvent.setup();
    vi.mocked(api.listTraces).mockResolvedValue({ items: [], nextCursor: null });
    renderAt("/traces?minSpans=9000");

    const table = await screen.findByRole("table", { name: "Traces" });
    expect(await within(table).findByText(/No trace matches the filters in the range/)).toBeVisible();

    const funnel = within(table).getByRole("button", { name: "Filter spans" });
    expect(funnel).toHaveAttribute("aria-pressed", "true");
    await user.click(funnel);
    expect(within(screen.getByRole("dialog", { name: "Filter spans" })).getByDisplayValue("9000")).toBeVisible();
  });

  it("ConsoleTraces_SortedAmongTheNewest_SaysSo", async () => {
    vi.mocked(api.listTraces).mockResolvedValue({ ...tracesPage, newestRead: 20_000 });
    renderAt("/traces?order=-spans");

    expect(await screen.findByText("Among the newest 20,000 traces of the range")).toBeVisible();
    expect(vi.mocked(api.listTraces).mock.lastCall?.[0].get("order")).toBe("-spans");
  });

  it("ConsoleTraces_BoxInTheAddress_NarrowsTheListOnTheServerAndKeepsTheChartsRange", async () => {
    const from = new Date(Date.now() - 20 * 60_000).toISOString();
    const to = new Date(Date.now() - 10 * 60_000).toISOString();
    renderAt(`/traces?range=1h&box=${from}~${to}~200~900`);

    expect(await screen.findByRole("button", { name: "Use as range" })).toBeVisible();

    // The box is a pick: the list below reads it, the chart keeps the whole range (ADR 0058).
    const list = vi.mocked(api.listTraces).mock.calls.at(-1)?.[0];
    expect(list?.get("from")).toBe(from);
    expect(list?.get("to")).toBe(to);
    expect(list?.get("minDurationMs")).toBe("200");
    expect(list?.get("maxDurationMs")).toBe("900");

    const chart = vi.mocked(api.traceDurations).mock.calls.at(-1)?.[0];
    expect(Date.parse(chart?.get("to") ?? "") - Date.parse(chart?.get("from") ?? "")).toBe(60 * 60_000);
    expect(chart?.has("minDurationMs")).toBe(false);
  });

  it("ConsoleTraces_BoxUsedAsRange_MakesItsWindowTheRangeAndClearedLeavesTheRange", async () => {
    const user = userEvent.setup();
    const from = new Date(Date.now() - 20 * 60_000).toISOString();
    const to = new Date(Date.now() - 10 * 60_000).toISOString();
    const { unmount } = render(
      <MemoryRouter initialEntries={[`/traces?range=1h&box=${from}~${to}~200~900`]}>
        <Routes>
          <Route
            path="/traces"
            element={
              <>
                <ConsoleTraces />
                <Where />
              </>
            }
          />
        </Routes>
      </MemoryRouter>,
    );

    await user.click(await screen.findByRole("button", { name: "Use as range" }));

    const address = new URLSearchParams(screen.getByRole("status", { name: "Address" }).textContent?.split("?")[1]);
    expect(address.get("from")).toBe(from);
    expect(address.get("to")).toBe(to);
    expect(address.has("range")).toBe(false);
    expect(address.has("box")).toBe(false);
    unmount();

    renderAt(`/traces?range=1h&box=${from}~${to}~200~900`);
    await user.click(await screen.findByRole("button", { name: /^Clear the pick/ }));

    await waitFor(() => expect(vi.mocked(api.listTraces).mock.calls.at(-1)?.[0].has("minDurationMs")).toBe(false));
    expect(screen.queryByRole("button", { name: "Use as range" })).not.toBeInTheDocument();
  });
});
