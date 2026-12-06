import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Outlet, Route, Routes, useLocation } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../../../api/client";
import { api } from "../../../api/client";
import type { ExploreParse, LogEntry } from "../../../api/types";
import type { ShellContext } from "../../../app/shellContext";
import { windowOf, type TimeChoice } from "../../../app/time";
import { durations, tracesPage } from "../../../traces/testTraces";
import { expectNoDeadMarks } from "../../../ui/instruments";
import { ConsoleExplore } from "./ConsoleExplore";

vi.mock("../../../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return {
    ...original,
    api: {
      parseExplore: vi.fn(),
      countLogs: vi.fn(),
      countTraces: vi.fn(),
      searchLogs: vi.fn(),
      summarizeLogs: vi.fn(),
      savedViews: vi.fn(),
      thingSummary: vi.fn(),
      listTraces: vi.fn(),
      traceDurations: vi.fn(),
      traceServices: vi.fn(),
      traceSummary: vi.fn(),
    },
  };
});

/** A line of the payments service, of a request, with attributes. */
const line: LogEntry = {
  id: 7,
  timestamp: "2026-12-03T09:58:00Z",
  observedTimestamp: "2026-12-03T09:58:00Z",
  severity: "Error",
  severityText: "Error",
  body: "Card declined by the provider",
  serviceName: "payments",
  environment: "production",
  traceId: "4bf92f3577b34da6a3ce929d0e0e4736",
  spanId: "00f067aa0ba902b7",
  attributes: { "customer.id": "88412", "http.route": "/pay" },
  resourceAttributes: {},
};

/** Every signal reads the query. */
const usable: ExploreParse = {
  terms: [{ field: "service", op: ":", value: "payments", key: null, start: 0, end: 16 }],
  signals: {
    logs: { usable: true, refusals: [] },
    traces: { usable: true, refusals: [] },
    metrics: { usable: true, refusals: [] },
  },
};

/** Says where the router is. */
function Where() {
  const location = useLocation();

  return <output aria-label="Address">{`${location.pathname}${location.search}`}</output>;
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route
          path="/explore/:signal"
          element={
            <>
              <ConsoleExplore />
              <Where />
            </>
          }
        />
      </Routes>
    </MemoryRouter>,
  );
}

/**
 * Explore inside a look's shell, whose top bar holds the range and Live (ADR 0022).
 *
 * @param path - The address.
 * @param choice - The range the top bar names.
 * @param live - Whether Live is on: the shell then asks screens to read again every 5 seconds.
 */
function renderInShell(path: string, choice: TimeChoice, live: boolean) {
  const shell = {
    status: { snapshot: null, error: null, environment: null, settled: true, choose: () => undefined },
    setScene: () => undefined,
    bar: null,
    time: { choice, refreshMs: live ? 5_000 : null, live, window: () => windowOf(choice, Date.now()) },
    timeInBar: true,
  } satisfies ShellContext;

  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route element={<Outlet context={shell} />}>
          <Route
            path="/explore/:signal"
            element={
              <>
                <ConsoleExplore />
                <Where />
              </>
            }
          />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

afterEach(() => vi.useRealTimers());

beforeEach(() => {
  localStorage.clear();
  vi.mocked(api.parseExplore).mockResolvedValue(usable);
  vi.mocked(api.countLogs).mockResolvedValue({ count: 212, more: false, bound: null });
  vi.mocked(api.countTraces).mockResolvedValue({ count: 20_000, more: true, bound: 20_000 });
  vi.mocked(api.searchLogs).mockResolvedValue({ items: [line], nextCursor: null });
  vi.mocked(api.summarizeLogs).mockResolvedValue({
    bucketSeconds: 3600,
    buckets: [],
    services: [{ name: "payments", count: 212 }],
    total: 212,
    errors: 3,
  });
  vi.mocked(api.savedViews).mockResolvedValue([]);
  vi.mocked(api.thingSummary).mockResolvedValue({
    kind: "service",
    name: "payments",
    environment: "production",
    health: "Warning",
    warnings: 1,
    cautions: 0,
    areas: [],
  });
  vi.mocked(api.listTraces).mockResolvedValue(tracesPage);
  vi.mocked(api.traceDurations).mockResolvedValue(durations);
  vi.mocked(api.traceServices).mockResolvedValue([]);
  vi.mocked(api.traceSummary).mockResolvedValue({
    traces: 40,
    previousTraces: null,
    failed: 2,
    slow: 4,
    p50Ms: 60,
    p95Ms: 210,
    services: 3,
  });
});

describe("ConsoleExplore", () => {
  it("ConsoleExplore_OldLogFilters_BecomeTermsBeforeTheLogsReadOnce", async () => {
    renderAt("/explore/logs?service=payments&severity=Error&range=24h");

    expect(await screen.findByText(/lines match the query/)).toBeVisible();
    expect(screen.getByRole("status", { name: "Address" })).toHaveTextContent(
      "/explore/logs?range=24h&q=service%3Apayments+AND+level%3E%3Derror",
    );

    // The logs read the query once, with the terms; nothing reads the old filters first.
    expect(api.searchLogs).toHaveBeenCalledTimes(1);
    expect(api.summarizeLogs).toHaveBeenCalledTimes(1);
    for (const read of [api.searchLogs, api.summarizeLogs]) {
      const sent = vi.mocked(read).mock.calls[0]?.[0] as URLSearchParams;
      expect(sent.get("q")).toBe("service:payments AND level>=error");
      expect(sent.has("service")).toBe(false);
    }
  });

  it("ConsoleExplore_LogsInSimple_SaysHowManyMatchAndListsTheNewestFive", async () => {
    renderAt("/explore/logs?q=service%3Apayments&range=24h");

    expect(await screen.findByText(/^212 lines match the query in the last 24 hours\. 3 are errors\.$/)).toBeVisible();
    expect(screen.getByRole("heading", { level: 1, name: "Explore" })).toBeVisible();
    expect(vi.mocked(api.searchLogs).mock.calls[0]?.[0].get("limit")).toBe("5");
    expect(vi.mocked(api.searchLogs).mock.calls[0]?.[0].get("q")).toBe("service:payments");
    expect(screen.getByRole("region", { name: "Lines" })).toBeVisible();
    expect(screen.queryByRole("region", { name: "Events" })).not.toBeInTheDocument();

    const tabs = screen.getByRole("navigation", { name: "Explore" });

    expect(within(tabs).getByRole("link", { name: /^Logs/ })).toHaveTextContent("Logs: 212");
    // The other tabs are counted after the open one, with the same query and window.
    expect(await within(tabs).findByRole("link", { name: /^Traces/ })).toHaveTextContent("Traces: 20,000+");
    // The bound the count stopped at is said, not only the plus.
    expect(within(tabs).getByRole("link", { name: /^Traces/ })).toHaveAccessibleDescription(
      "Counted among the newest 20,000 of the range.",
    );
    expect(vi.mocked(api.countTraces).mock.calls[0]?.[0].get("q")).toBe("service:payments");
    expect(within(tabs).getByRole("link", { name: /^Traces/ })).toHaveAttribute(
      "href",
      "/explore/traces?q=service%3Apayments&range=24h",
    );
    expect(api.countLogs).not.toHaveBeenCalled();
  });

  it("ConsoleExplore_LogVolume_EachBarLeadsToItsSliceKeepingTheQuery", async () => {
    // Two hours of the last 24, stacked by level; each bar is a link to its own hour, with the query kept (ADR 0058).
    const hour = 3_600_000;
    const first = new Date(Math.floor(Date.now() / hour) * hour - 3 * hour).toISOString();
    const second = new Date(Date.parse(first) + hour).toISOString();
    vi.mocked(api.summarizeLogs).mockResolvedValue({
      bucketSeconds: 3600,
      buckets: [
        { start: first, total: 200, errors: 2, levels: { Information: 198, Error: 2 } },
        { start: second, total: 12, errors: 1, levels: { Information: 11, Error: 1 } },
      ],
      services: [{ name: "payments", count: 212 }],
      total: 212,
      errors: 3,
    });
    const { container } = renderAt("/explore/logs?q=service%3Apayments&range=24h");

    const volume = await screen.findByRole("region", { name: "Log volume" });
    expect(within(volume).getByRole("application", { name: /^Log volume by level/ })).toBeInTheDocument();
    const bars = within(volume).getAllByRole("link", { name: /Click to show only this slice$/ });
    expect(bars).toHaveLength(2);
    expect(bars[0]).toHaveAccessibleName(/Info 198, Warning 0, Error and fatal 2/);

    const href = bars[0]?.getAttribute("href") ?? "";
    const params = new URLSearchParams(href.slice(href.indexOf("?") + 1));
    expect(href.startsWith("/explore/logs?")).toBe(true);
    expect(params.get("q")).toBe("service:payments");
    expect(params.get("range")).toBeNull();
    expect(params.get("from")).toBe(first);
    expect(params.get("to")).toBe(second);
    expectNoDeadMarks(container);

    await userEvent.setup().click(bars[1] as HTMLElement);
    expect(screen.getByRole("status", { name: "Address" })).toHaveTextContent(`from=${encodeURIComponent(second)}`);
  });

  it("ConsoleExplore_LineOpened_ShowsWhatMattersItsRequestItsServiceAndTheLinesAround", async () => {
    const user = userEvent.setup();
    renderAt("/explore/logs?q=customer.id%3A88412");
    vi.mocked(api.parseExplore).mockResolvedValue({
      ...usable,
      terms: [{ field: "attribute", op: ":", value: "88412", key: "customer.id", start: 0, end: 17 }],
    });

    await user.click(await screen.findByRole("button", { name: /09:58/ }));

    const opened = screen.getByRole("group", { name: "Line" });

    expect(within(opened).getByText("Card declined by the provider")).toBeVisible();
    expect(within(opened).getByText("88412")).toBeVisible();
    expect(within(opened).getByRole("link", { name: "Its request →" })).toHaveAttribute(
      "href",
      "/traces/4bf92f3577b34da6a3ce929d0e0e4736",
    );
    expect(await within(opened).findByText("· failing")).toBeVisible();
    expect(within(opened).getByRole("link", { name: /^payments/ })).toHaveAttribute("href", "/services/payments");

    await user.click(within(opened).getByRole("button", { name: "Lines around it" }));

    expect(screen.getByRole("status", { name: "Address" })).toHaveTextContent("around=2026-12-03T09%3A58%3A00Z");
  });

  it("ConsoleExplore_TermTracesCannotUse_GreysTheTabAndSaysWhyInsteadOfReading", async () => {
    const user = userEvent.setup();
    const reason = "Traces have no level; level: is for log lines. A failed request shows as Failed.";
    vi.mocked(api.parseExplore).mockResolvedValue({
      terms: [
        { field: "service", op: ":", value: "payments", key: null, start: 0, end: 16 },
        { field: "level", op: ">=", value: "error", key: null, start: 17, end: 29 },
      ],
      signals: {
        logs: { usable: true, refusals: [] },
        traces: { usable: false, refusals: [{ start: 17, end: 29, reason }] },
        metrics: { usable: true, refusals: [] },
      },
    });
    renderAt("/explore/traces?q=service%3Apayments+level%3E%3Derror");

    const refused = await screen.findByRole("region", { name: "Traces cannot use the query" });

    expect(within(refused).getByText(reason)).toBeVisible();
    expect(within(refused).getByText("level>=error")).toBeVisible();
    // The reason is read out with the tab, not only shown on hover.
    expect(screen.getByRole("link", { name: /^Traces/ })).toHaveAttribute("aria-describedby", "ex-tab-why-traces");
    expect(screen.getByRole("link", { name: /^Traces/ })).toHaveAccessibleDescription(reason);
    expect(api.listTraces).not.toHaveBeenCalled();
    expect(api.countTraces).not.toHaveBeenCalled();

    await user.click(within(refused).getByRole("button", { name: "Remove it" }));

    expect(screen.getByRole("status", { name: "Address" })).toHaveTextContent("/explore/traces?q=service%3Apayments");
  });

  it("ConsoleExplore_TracesDotChart_EachDotLinksToItsTraceKeepingTheRange", async () => {
    const range = "from=2026-11-09T11%3A00%3A00.000Z&to=2026-11-09T13%3A00%3A00.000Z";
    const { container } = renderAt(`/explore/traces?q=service%3Apayments&${range}`);

    const chart = await screen.findByRole("application", { name: /^Trace durations/ });
    const dots = await within(chart).findAllByRole("link", { name: /Click to open the trace$/ });
    expect(dots).toHaveLength(3);

    for (const dot of dots) {
      const href = dot.getAttribute("href") ?? "";
      const params = new URLSearchParams(href.slice(href.indexOf("?") + 1));

      // A dot is a link to its trace at its moment, and the time range goes along (ADR 0058).
      expect(href).toMatch(/^\/traces\/[0-9a-f]{32}\?/);
      expect(params.get("at")).not.toBeNull();
      expect(params.get("from")).toBe("2026-11-09T11:00:00.000Z");
      expect(params.get("to")).toBe("2026-11-09T13:00:00.000Z");
    }

    expectNoDeadMarks(chart.parentElement as HTMLElement);
    expect(container.querySelector("[data-instrument=dot-chart]")).not.toBeNull();
  });

  it("ConsoleExplore_TracesTab_ReadsTheQueryWorstFirstWithItsSentence", async () => {
    renderAt("/explore/traces?q=service%3Apayments");

    expect(await screen.findByText(/^40 requests match the query .*2 failed; they are listed first\.$/)).toBeVisible();
    await waitFor(() => expect(vi.mocked(api.listTraces).mock.calls[0]?.[0].get("q")).toBe("service:payments"));
    expect(vi.mocked(api.listTraces).mock.calls[0]?.[0].get("order")).toBe("worst");
    expect(await screen.findByRole("link", { name: /^Logs/ })).toHaveTextContent("Logs: 212");
  });

  it("ConsoleExplore_LogsReadFails_StopsCountingTheTab", async () => {
    vi.mocked(api.searchLogs).mockRejectedValue(new Error("The server is down."));
    vi.mocked(api.summarizeLogs).mockRejectedValue(new Error("The server is down."));
    renderAt("/explore/logs?q=service%3Apayments");

    expect(await screen.findByRole("alert")).toHaveTextContent("The server is down.");
    await waitFor(() => expect(screen.getByRole("link", { name: /^Logs/ })).toHaveTextContent(/^Logs$/));
  });

  it("ConsoleExplore_TracesReadFails_StopsCountingTheTab", async () => {
    vi.mocked(api.listTraces).mockRejectedValue(new Error("The server is down."));
    renderAt("/explore/traces?q=service%3Apayments");

    expect(await screen.findByRole("alert")).toHaveTextContent("Could not refresh");
    await waitFor(() => expect(screen.getByRole("link", { name: /^Traces/ })).toHaveTextContent(/^Traces$/));
  });

  it("ConsoleExplore_TracesInSimple_ListsFiveWithoutFiltersOrPagingAndLeadsToAdvanced", async () => {
    const user = userEvent.setup();
    localStorage.setItem("veyra.view", "simple");
    renderAt("/explore/traces?q=service%3Apayments");

    await waitFor(() => expect(vi.mocked(api.listTraces).mock.calls[0]?.[0].get("limit")).toBe("5"));
    const every = await screen.findByText("Every trace →");
    const list = within(screen.getByRole("table", { name: "Traces" }));

    expect(list.queryByRole("button", { name: /^Filter/ })).not.toBeInTheDocument();
    expect(screen.queryByText(/Load more/)).not.toBeInTheDocument();

    await user.click(every);

    expect(localStorage.getItem("veyra.view")).toBe("advanced");
  });

  it("ConsoleExplore_LineOpenedInAdvanced_ShowsEveryAttributeTheStackAndItsTracesRecordsWhereItStands", async () => {
    const user = userEvent.setup();
    localStorage.setItem("veyra.view", "advanced");
    const failed = { ...line, attributes: { ...line.attributes, "exception.stacktrace": "at Pay() in Pay.cs:line 3" } };
    // The trace's other records are read by its ID; the list by the query.
    vi.mocked(api.searchLogs).mockImplementation((params) =>
      Promise.resolve({
        items: params.get("traceId") ? [failed, { ...line, id: 8, body: "Retrying the card" }] : [failed],
        nextCursor: null,
      }),
    );
    renderAt("/explore/logs?q=service%3Apayments");

    await user.click(await screen.findByRole("button", { name: /09:58/ }));

    const opened = screen.getByRole("group", { name: "Line" });

    // No inspector beside the list: the line opens where it stands, and Advanced adds the rest below what Simple shows.
    expect(screen.queryByRole("region", { name: /^Event$/ })).not.toBeInTheDocument();
    expect(within(opened).getByRole("link", { name: "Its request →" })).toBeVisible();
    expect(within(opened).getByRole("heading", { name: "Attributes" })).toBeInTheDocument();
    expect(within(opened).getByRole("list", { name: "Stack trace" })).toBeInTheDocument();
    expect(await within(opened).findByText("Retrying the card")).toBeInTheDocument();
  });

  it("ConsoleExplore_QueryDoesNotParse_SaysWhereAndReadsNothing", async () => {
    vi.mocked(api.parseExplore).mockRejectedValue(
      new (await import("../../../api/client")).ApiError(400, "Expected a value.", {
        detail: "Expected a value.",
        position: 8,
      }),
    );
    renderAt("/explore/logs?q=service%3A");

    expect(await screen.findByRole("alert")).toHaveTextContent("At 9: Expected a value.");
    expect(api.searchLogs).not.toHaveBeenCalled();
  });
});

/*
 * The coverage test of ADR 0058 for the old Log explorer's drill-ins: each has its place in Explore's Logs tab before
 * the old screen redirects. The inspector beside the list became the Advanced part of a line opened where it stands;
 * the records of a line's trace are in that part; the export is in the query bar.
 */
describe("Explore's coverage of the old Log explorer's drill-ins (ADR 0058)", () => {
  const failed: LogEntry = {
    ...line,
    hostName: "web-02",
    attributes: {
      ...line.attributes,
      "exception.type": "System.TimeoutException",
      "exception.stacktrace": "at Pay() in Pay.cs:line 3",
    },
  };

  beforeEach(() => {
    localStorage.setItem("veyra.view", "advanced");
    vi.mocked(api.searchLogs).mockImplementation((params) =>
      Promise.resolve({
        items: params.get("traceId") ? [failed, { ...line, id: 8, body: "Retrying the card" }] : [failed],
        nextCursor: null,
      }),
    );
  });

  /** Opens the line where it stands and answers its group. */
  async function openLine() {
    renderAt("/explore/logs?q=service%3Apayments");
    await userEvent.setup().click(await screen.findByRole("button", { name: /09:58/ }));

    return within(screen.getByRole("group", { name: "Line" }));
  }

  it.each([
    ["the inspector's exception", "Exception", "System.TimeoutException"],
    ["the inspector's stack trace", "Stack trace", "Pay.cs"],
    ["the inspector's attributes", "Attributes", "customer.id"],
    ["the inspector's correlation", "Correlation", "web-02"],
  ])("Coverage_OldLogDrillIn_HasItsPlace: %s", async (_name, heading, shows) => {
    const opened = await openLine();

    expect(opened.getByRole("heading", { name: heading })).toBeInTheDocument();
    expect(opened.getAllByText(new RegExp(shows)).length).toBeGreaterThan(0);
  });

  it("Coverage_OldLogDrillIn_HasItsPlace: the inspector's JSON", async () => {
    const opened = await openLine();

    expect(opened.getByRole("button", { name: "Copy JSON" })).toBeInTheDocument();
  });

  it("Coverage_OldLogDrillIn_HasItsPlace: the records of the line's trace", async () => {
    const opened = await openLine();

    expect(await opened.findByText("Retrying the card")).toBeInTheDocument();
    expect(opened.getByRole("button", { name: "Show only the trace's records" })).toBeInTheDocument();
  });

  it("Coverage_OldLogDrillIn_HasItsPlace: the export", async () => {
    const user = userEvent.setup();
    renderAt("/explore/logs?q=service%3Apayments");

    await user.click(await screen.findByRole("button", { name: /^Export/ }));

    expect(screen.getByRole("button", { name: "CSV, for a spreadsheet" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "NDJSON, one record a line" })).toBeInTheDocument();
  });

  it("ConsoleExplore_LiveOn_ReadsAgainOnItsIntervalAndKeepsTheQuery", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    renderInShell("/explore/logs?q=service%3Apayments&range=15m", { preset: "15m", from: null, to: null }, true);
    await screen.findByText(/^212 lines match the query/);
    const read = vi.mocked(api.searchLogs).mock.calls.length;
    const counted = vi.mocked(api.countTraces).mock.calls.length;

    expect(counted).toBeGreaterThan(0);

    // Each tick of Live reads the open tab again and counts the others again, with the same query (ADR 0022).
    for (const tick of [1, 2]) {
      await act(() => vi.advanceTimersByTimeAsync(5_000));

      await waitFor(() => expect(vi.mocked(api.searchLogs).mock.calls.length).toBeGreaterThanOrEqual(read + tick));
      await waitFor(() => expect(vi.mocked(api.countTraces).mock.calls.length).toBeGreaterThanOrEqual(counted + tick));
      expect(vi.mocked(api.searchLogs).mock.calls.at(-1)?.[0].get("q")).toBe("service:payments");
      expect(vi.mocked(api.countTraces).mock.calls.at(-1)?.[0].get("q")).toBe("service:payments");
    }

    // The read window moves with now, and the address keeps the query and the range as they were.
    const last = vi.mocked(api.searchLogs).mock.calls.at(-1)?.[0];
    expect(Date.parse(last?.get("to") ?? "") - Date.parse(last?.get("from") ?? "")).toBe(15 * 60_000);
    expect(screen.getByRole("status", { name: "Address" })).toHaveTextContent(
      "/explore/logs?q=service%3Apayments&range=15m",
    );
    expect(screen.getByText(/^212 lines match the query/)).toBeVisible();
  });

  it("ConsoleExplore_LiveOffWithAWindowOfItsOwn_DoesNotReadAgain", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const choice = { preset: null, from: "2026-12-03T08:00:00.000Z", to: "2026-12-03T09:00:00.000Z" };
    renderInShell(`/explore/logs?q=service%3Apayments&from=${choice.from}&to=${choice.to}`, choice, false);
    await screen.findByText(/^212 lines match the query/);
    await waitFor(() => expect(api.countTraces).toHaveBeenCalled());
    const read = vi.mocked(api.searchLogs).mock.calls.length;
    const counted = vi.mocked(api.countTraces).mock.calls.length;

    await act(() => vi.advanceTimersByTimeAsync(15_000));

    expect(vi.mocked(api.searchLogs).mock.calls.length).toBe(read);
    expect(vi.mocked(api.countTraces).mock.calls.length).toBe(counted);
  });

  it("ConsoleExplore_LiveOnOverAWindowOfItsOwn_DoesNotReadTheLogsAgain", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const choice = { preset: null, from: "2026-12-03T08:00:00.000Z", to: "2026-12-03T09:00:00.000Z" };
    renderInShell(`/explore/logs?q=service%3Apayments&from=${choice.from}&to=${choice.to}`, choice, true);
    await screen.findByText(/^212 lines match the query/);
    const read = vi.mocked(api.searchLogs).mock.calls.length;
    const summed = vi.mocked(api.summarizeLogs).mock.calls.length;

    // A window that ends in the past has nothing new to follow, so Live does not read it again.
    await act(() => vi.advanceTimersByTimeAsync(15_000));

    expect(vi.mocked(api.searchLogs).mock.calls.length).toBe(read);
    expect(vi.mocked(api.summarizeLogs).mock.calls.length).toBe(summed);
  });

  it("ConsoleExplore_LiveOnAfterLoadOlder_KeepsTheOlderPages", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    localStorage.setItem("veyra.view", "advanced");
    const older = { ...line, id: 3, timestamp: "2026-12-03T09:40:00Z", body: "Older retry of the card" };
    const newer = { ...line, id: 9, timestamp: "2026-12-03T09:59:00Z", body: "Newest decline" };
    vi.mocked(api.searchLogs).mockImplementation((params) =>
      Promise.resolve(
        params.get("cursor") === "after-7"
          ? { items: [older], nextCursor: "after-3" }
          : { items: [newer, line], nextCursor: "after-7" },
      ),
    );
    vi.mocked(api.searchLogs).mockResolvedValueOnce({ items: [line], nextCursor: "after-7" });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderInShell("/explore/logs?q=service%3Apayments&range=15m", { preset: "15m", from: null, to: null }, true);
    await user.click(await screen.findByRole("button", { name: "Load older →" }));
    await screen.findByText("Older retry of the card");
    const read = vi.mocked(api.searchLogs).mock.calls.length;

    // Live reads the newest page again; the newer line joins the top and the older page stays below it.
    await act(() => vi.advanceTimersByTimeAsync(5_000));
    await waitFor(() => expect(vi.mocked(api.searchLogs).mock.calls.length).toBeGreaterThan(read));

    expect(await screen.findByText("Newest decline")).toBeVisible();
    expect(screen.getByText("Older retry of the card")).toBeVisible();
    expect(screen.getAllByText("Card declined by the provider")).toHaveLength(1);

    // Paging goes on from the oldest line loaded, not again from the newest page.
    await user.click(screen.getByRole("button", { name: "Load older →" }));
    await waitFor(() => expect(vi.mocked(api.searchLogs).mock.calls.at(-1)?.[0].get("cursor")).toBe("after-3"));
  });
});
