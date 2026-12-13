import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Outlet, Route, Routes, useLocation } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../../../api/client";
import { api } from "../../../api/client";
import type { ExploreParse, LineInsight, LogEntry, LogSummary } from "../../../api/types";
import type { ShellContext } from "../../../app/shellContext";
import { windowOf, type TimeChoice } from "../../../app/time";
import { dayOfEventTypes } from "../../../logs/testEventTypes";
import { SessionContext, type SessionValue } from "../../../session/SessionContext";
import { durations, tracesPage } from "../../../traces/testTraces";
import { expectNoDeadMarks } from "../../../ui/instruments";
import { ConsoleExplore } from "./ConsoleExplore";

vi.mock("../../../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return {
    ...original,
    api: {
      parseExplore: vi.fn(),
      logSuggestions: vi.fn(),
      countLogs: vi.fn(),
      logEventTypes: vi.fn(),
      countTraces: vi.fn(),
      searchLogs: vi.fn(),
      logLine: vi.fn(),
      trace: vi.fn(),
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

/** A deadlock victim's line, as a SQL Server client writes it in German, with a name in code and an ID. */
const victimLine: LogEntry = {
  ...line,
  id: 9,
  body:
    "Controlling board data failed (Uid: 6804be4d-91bd-449e-9075-66430fe5db2a). Error: " +
    "ControllingBoardImportJobStep FAILED: SqlException: Die Transaktion (Prozess-ID 55) wurde als Deadlockopfer " +
    "ausgewählt.",
  attributes: {
    "exception.type": "Microsoft.Data.SqlClient.SqlException",
    "code.function": "VPower2.Jobs.ControllingBoardImportJobStep.RunAsync",
    "board.uid": "6804be4d-91bd-449e-9075-66430fe5db2a",
  },
};

/** What the server knows of it: the deadlock it lost, and 14 like it in the day, the first after 2.3.1. */
const victimInsight: LineInsight = {
  diagnosis: {
    id: "sqlserver-deadlock-victim",
    headline: "SQL Server chose this request as a deadlock victim.",
    meaning: "Session 55 and another session each held a lock the other needed.",
    fix: ["Retry the transaction.", "Take the tables in the same order.", "Read the deadlock's graph."],
    session: 55,
    deadlock: {
      engine: "microsoft.sql_server",
      server: "VPOWER-SQL",
      deadlock: {
        key: "d1",
        at: "2026-12-03T09:58:01Z",
        summary: "VPower2.Worker and vpower2-api wanted each other's locks on VPower.dbo.Board · PK_Board.",
        processes: [
          {
            id: "p55",
            session: 55,
            program: "vpower2-api",
            host: "app-01",
            login: "vpower",
            database: "VPower",
            victim: true,
            waits: "U on KEY: 7:1",
            name: "Update of BoardImport",
            text: "UPDATE BoardImport SET State = 2",
          },
          {
            id: "p72",
            session: 72,
            program: "VPower2.Worker",
            host: "app-02",
            login: "vpower",
            database: "VPower",
            victim: false,
            waits: "X on KEY: 7:2",
            name: "Update of Board",
            text: "UPDATE Board SET Total = 1",
          },
        ],
        resources: [
          { kind: "key", target: "VPower.dbo.Board · PK_Board", holders: ["p55 (X)"], waiters: ["p72 (U)"] },
          {
            kind: "key",
            target: "VPower.dbo.BoardImport · PK_BoardImport",
            holders: ["p72 (X)"],
            waiters: ["p55 (U)"],
          },
        ],
      },
    },
  },
  history: {
    query: 'service:payments env:production "Controlling board data failed (Uid:"',
    hours: Array.from({ length: 24 }, (_, index) => ({
      at: new Date(Date.parse("2026-12-03T09:00:00Z") - (23 - index) * 3_600_000).toISOString(),
      count: index === 23 ? 3 : index >= 18 ? 2 : index === 5 ? 1 : 0,
    })),
    days: Array.from({ length: 14 }, (_, index) => ({
      at: new Date(Date.parse("2026-12-03T00:00:00Z") - (13 - index) * 86_400_000).toISOString(),
      count: index >= 10 ? 5 : 0,
    })),
    firstSeen: "2026-11-30T09:12:00Z",
    firstVersion: "2.3.1",
    version: "2.3.1",
  },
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
  vi.mocked(api.logEventTypes).mockResolvedValue(dayOfEventTypes);
  vi.mocked(api.countLogs).mockResolvedValue({ count: 212, more: false, bound: null });
  vi.mocked(api.countTraces).mockResolvedValue({ count: 20_000, more: true, bound: 20_000 });
  vi.mocked(api.searchLogs).mockResolvedValue({ items: [line], nextCursor: null });
  vi.mocked(api.logLine).mockResolvedValue({ diagnosis: null, history: null });
  vi.mocked(api.trace).mockRejectedValue(new Error("No trace in these tests."));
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
    health: "Critical",
    criticals: 1,
    warnings: 0,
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
    const summary: LogSummary = {
      bucketSeconds: 3600,
      buckets: [
        { start: first, total: 200, errors: 2, levels: { Information: 198, Error: 2 } },
        { start: second, total: 12, errors: 1, levels: { Information: 11, Error: 1 } },
      ],
      services: [{ name: "payments", count: 212 }],
      total: 212,
      errors: 3,
    };
    // The card is drawn before the counts arrive, saying it is counting. The counts are held until it is, so the test
    // sees both steps in the same order however busy the machine is, rather than racing the counts to the card.
    const held: (() => void)[] = [];
    let counted = false;
    vi.mocked(api.summarizeLogs).mockImplementation(() =>
      counted ? Promise.resolve(summary) : new Promise((resolve) => held.push(() => resolve(summary))),
    );
    const { container } = renderAt("/explore/logs?q=service%3Apayments&range=24h");

    const volume = await screen.findByRole("region", { name: "Log volume" });
    expect(within(volume).getByText("Counting…")).toBeInTheDocument();
    expect(within(volume).queryByRole("application")).not.toBeInTheDocument();

    await act(async () => {
      counted = true;
      held.splice(0).forEach((answer) => answer());
      await Promise.resolve();
    });

    expect(await within(volume).findByRole("application", { name: /^Log volume by level/ })).toBeInTheDocument();
    const bars = within(volume).getAllByRole("link", { name: /Click to show only this slice$/ });
    expect(bars).toHaveLength(2);
    expect(bars[0]).toHaveAccessibleName(/Info 198, Warning 0, Error 2, Fatal 0/);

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

  it("ConsoleExplore_FiltersInAdvanced_SitInTheQueryCardAboveTheTabs", async () => {
    localStorage.setItem("veyra.view", "advanced");
    renderAt("/explore/logs?q=service%3Apayments");

    const filters = await screen.findByRole("group", { name: "Filters" });
    const card = screen.getByRole("search", { name: "Query" }).closest(".ex-bar");
    expect(card).not.toBeNull();
    expect(card).toContainElement(filters);
    expect(screen.queryByRole("region", { name: "By level" })).not.toBeInTheDocument();
  });

  it("ConsoleExplore_LogVolumeLegend_IsTheLevelsEachLeadingToItsLevelAndQuietWhenNone", async () => {
    const hour = 3_600_000;
    const first = new Date(Math.floor(Date.now() / hour) * hour - 2 * hour).toISOString();
    vi.mocked(api.summarizeLogs).mockResolvedValue({
      bucketSeconds: 3600,
      buckets: [{ start: first, total: 12, errors: 3, levels: { Information: 9, Error: 2, Fatal: 1 } }],
      services: [{ name: "payments", count: 12 }],
      levels: { Information: 9, Error: 2, Fatal: 1 },
      total: 12,
      errors: 3,
    });
    renderAt("/explore/logs?q=service%3Apayments&range=24h");

    const volume = await screen.findByRole("region", { name: "Log volume" });
    const error = await within(volume).findByRole("link", { name: /^Error 2/ });
    const params = new URLSearchParams((error.getAttribute("href") ?? "").split("?")[1]);
    expect(params.get("q")).toBe("service:payments AND level:error");
    expect(params.get("range")).toBe("24h");
    expect(within(volume).getByRole("link", { name: /^Fatal 1/ })).toBeVisible();
    expect(
      within(volume)
        .getByRole("link", { name: /^Warning 0/ })
        .closest("li"),
    ).toHaveClass("quiet");
    expect(error.closest("li")).not.toHaveClass("quiet");
  });

  it("ConsoleExplore_ListSwitchInAdvanced_ShowsLinesOrEventTypesInOneCard", async () => {
    localStorage.setItem("veyra.view", "advanced");
    renderAt("/explore/logs?range=24h");

    const lines = await screen.findByRole("region", { name: "Lines" });
    expect(screen.queryByRole("region", { name: "Event types" })).not.toBeInTheDocument();
    const switcher = within(lines).getByRole("navigation", { name: "List" });
    expect(within(switcher).getByRole("link", { name: /^Lines/ })).toHaveAttribute("aria-current", "true");

    await userEvent.setup().click(within(switcher).getByRole("link", { name: /^Event types/ }));

    const types = await screen.findByRole("region", { name: "Event types" });
    expect(screen.getByRole("status", { name: "Address" })).toHaveTextContent("list=types");
    expect(screen.queryByRole("region", { name: "Lines" })).not.toBeInTheDocument();
    expect(within(types).getByRole("link", { name: /^Event types/ })).toHaveAttribute("aria-current", "true");
    expect(
      within(types)
        .getByRole("link", { name: /^Lines/ })
        .getAttribute("href"),
    ).not.toContain("list=");
  });

  it("ConsoleExplore_ListSwitchInSimple_IsNotThere", async () => {
    renderAt("/explore/logs?range=24h&list=types");

    expect(await screen.findByRole("region", { name: "Lines" })).toBeVisible();
    expect(screen.queryByRole("navigation", { name: "List" })).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Event types" })).not.toBeInTheDocument();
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

  it("ConsoleExplore_TracesFilters_SitInTheQueryCard", async () => {
    renderAt("/explore/traces?q=service%3Apayments");

    const filters = await screen.findByRole("group", { name: "Filters" });
    expect(screen.getByRole("search", { name: "Query" }).closest(".ex-bar")).toContainElement(filters);
    expect(within(filters).getByRole("combobox", { name: "Order" })).toBeVisible();
  });

  it("ConsoleExplore_MetricsFind_SitsInTheQueryCard", async () => {
    renderAt("/explore/metrics");

    const find = await screen.findByRole("searchbox", { name: "Find a host or service" });
    expect(screen.getByRole("search", { name: "Query" }).closest(".ex-bar")).toContainElement(find);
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

  it("ConsoleExplore_LineOpened_HeadsWithItsLevelFullTimeAndWhereItRan", async () => {
    const user = userEvent.setup();
    vi.mocked(api.searchLogs).mockResolvedValue({ items: [{ ...line, hostName: "web-02" }], nextCursor: null });
    renderAt("/explore/logs?q=service%3Apayments");

    await user.click(await screen.findByRole("button", { name: /09:58/ }));

    const opened = within(screen.getByRole("group", { name: "Line" }));

    expect(opened.getByText("Error")).toHaveClass("ex-line-level");
    expect(opened.getByText(/^2026-12-03 /).closest("time")).toHaveAttribute("dateTime", line.timestamp);
    expect(opened.getByText("web-02")).toBeVisible();
    expect(opened.getByText("production")).toBeVisible();
  });

  it("ConsoleExplore_LineOpenedInAdvanced_SaysEachThingOnceWithItsTraceBeside", async () => {
    const user = userEvent.setup();
    localStorage.setItem("veyra.view", "advanced");
    const repeating: LogEntry = {
      ...line,
      attributes: {
        ...line.attributes,
        "message_template.text": line.body,
        TraceId: line.traceId ?? "",
        ParentId: "ef70be3d84a0bf25",
      },
    };
    const before: LogEntry = { ...line, id: 8, timestamp: "2026-12-03T09:57:59.972Z", body: "Retrying the card" };
    vi.mocked(api.searchLogs).mockImplementation((params) =>
      Promise.resolve({ items: params.get("traceId") ? [before, repeating] : [repeating], nextCursor: null }),
    );
    vi.mocked(api.parseExplore).mockResolvedValue({
      ...usable,
      terms: [{ field: "attribute", op: ":", value: "88412", key: "customer.id", start: 0, end: 17 }],
    });
    renderAt("/explore/logs?q=customer.id%3A88412");

    await user.click(await screen.findByRole("button", { name: /09:58/ }));

    const opened = within(screen.getByRole("group", { name: "Line" }));
    const trace = within(opened.getByRole("region", { name: "Trace" }));

    // The message once; an attribute that only repeats it is named under it.
    expect(opened.getAllByText(line.body)).toHaveLength(1);
    expect(opened.getByText(/^Also carried as/)).toHaveTextContent("message_template.text");
    // The attributes once, in the table, the one the query asked about marked.
    expect(opened.getAllByText("88412")).toHaveLength(1);
    expect(opened.getByText("88412").closest(".asked")).toHaveTextContent("In the query");
    // The trace's IDs on its card, with the keys that repeat them, and not among the attributes.
    expect(trace.getByText("ef70be3d84a0bf25")).toBeInTheDocument();
    expect(trace.getByText("TraceId")).toBeInTheDocument();
    expect(opened.queryByText("Trace ID")).not.toBeInTheDocument();
    // Its records as a timeline from the first, this line marked rather than said again.
    expect(await trace.findByRole("button", { current: true })).toHaveTextContent(/\+28 ms.*This line/);
    expect(trace.getByRole("button", { name: /Retrying the card/ })).toHaveTextContent("+0 ms");
  });

  it("ConsoleExplore_DeadlockVictimOpened_SaysWhatHappenedAndTheFirstStepsInSimple", async () => {
    const user = userEvent.setup();
    vi.mocked(api.searchLogs).mockResolvedValue({ items: [victimLine], nextCursor: null });
    vi.mocked(api.logLine).mockResolvedValue(victimInsight);
    renderAt("/explore/logs?q=service%3Apayments");

    await user.click(await screen.findByRole("button", { name: /09:58/ }));

    const opened = within(screen.getByRole("group", { name: "Line" }));

    // The band: what happened, the step and the exception that said it, and how often it came since when.
    expect(
      await opened.findByRole("heading", { name: "SQL Server chose this request as a deadlock victim." }),
    ).toBeVisible();
    expect(opened.getByText("ControllingBoardImportJobStep · SqlException · error 1205")).toBeVisible();
    expect(opened.getByText("14× in 24 h")).toBeVisible();
    expect(opened.getByText("since 2.3.1")).toBeVisible();
    // The message once, its lead in bold, its text the message.
    expect(opened.getByText("Controlling board data failed").tagName).toBe("STRONG");
    expect(opened.getByText("Controlling board data failed").closest("p")).toHaveTextContent(
      victimLine.body.slice(0, 120),
    );
    // Simple: why in one sentence, the first two steps, and no picture.
    expect(opened.getByText(/Session 55 and another session/)).toBeVisible();
    const fix = within(opened.getByRole("region", { name: "How to fix it" }));
    expect(fix.getAllByRole("listitem")).toHaveLength(2);
    expect(opened.queryByRole("img")).not.toBeInTheDocument();
    expect(opened.queryByRole("region", { name: "Seen before" })).not.toBeInTheDocument();
  });

  it("ConsoleExplore_DeadlockVictimOpenedInAdvanced_DrawsTheDeadlockAndTheLinesLikeIt", async () => {
    const user = userEvent.setup();
    localStorage.setItem("veyra.view", "advanced");
    vi.mocked(api.searchLogs).mockResolvedValue({ items: [victimLine], nextCursor: null });
    vi.mocked(api.logLine).mockResolvedValue(victimInsight);
    renderAt("/explore/logs?q=service%3Apayments");

    await user.click(await screen.findByRole("button", { name: /09:58/ }));

    const opened = within(screen.getByRole("group", { name: "Line" }));

    // The deadlock as a picture, opening on its server's Blocking area.
    expect(await opened.findByRole("img", { name: victimInsight.diagnosis?.deadlock?.deadlock.summary })).toBeVisible();
    expect(opened.getByText("Session 55")).toBeInTheDocument();
    expect(opened.getByRole("link", { name: "Open the deadlock →" }).getAttribute("href")).toMatch(
      /^\/databases\/microsoft\.sql_server\/VPOWER-SQL\/blocking.*#blocking-deadlocks-part$/,
    );
    expect(within(opened.getByRole("region", { name: "How to fix it" })).getAllByRole("listitem")).toHaveLength(3);
    // The lines like it: a bar per hour, its own last, and the day they began with the version.
    const seen = within(opened.getByRole("region", { name: "Seen before" }));
    const hours = [...seen.getByRole("group", { name: "Lines like it by hour" }).querySelectorAll("[data-mark=bar]")];
    expect(hours).toHaveLength(24);
    expect(hours.at(-1)).toHaveClass("marked");
    expect(hours.at(-1)?.getAttribute("aria-label")).toMatch(/: 3 lines\. Click to open those lines$/);
    expect(hours.at(-1)?.getAttribute("href")).toContain("/explore/logs?");
    const began = seen.getByRole("group", { name: "Lines like it by day" }).querySelector("[data-mark=dot].change");
    expect(began?.getAttribute("aria-label")).toMatch(/, 2\.3\.1\. Click to open those lines$/);
    expectNoDeadMarks(opened.getByRole("region", { name: "Seen before" }));
    // The attributes drawn as what they are: a name in code by its parts, an ID short with its copy button.
    expect(opened.getByText("RunAsync").closest(".ex-crumb")).toHaveClass("last");
    expect(opened.getByRole("button", { name: "Copy board.uid" })).toBeVisible();
  });

  it("ConsoleExplore_LongMessageInSimple_StartsFoldedAndOpensWhole", async () => {
    const user = userEvent.setup();
    const long: LogEntry = { ...line, body: `Card declined. ${"The provider said no. ".repeat(12)}` };
    vi.mocked(api.searchLogs).mockResolvedValue({ items: [long], nextCursor: null });
    renderAt("/explore/logs?q=service%3Apayments");

    await user.click(await screen.findByRole("button", { name: /09:58/ }));

    const message = screen.getByRole("group", { name: "Line" }).querySelector(".ex-line-message");
    expect(message).not.toHaveTextContent(long.body.trim());
    await user.click(within(message as HTMLElement).getByRole("button", { name: "show the whole message" }));
    expect(message).toHaveTextContent(long.body.trim());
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

  it("ConsoleExplore_TypingAProperty_OffersItsNamesThenItsValuesFromTheCatalog", async () => {
    vi.mocked(api.logSuggestions).mockImplementation((params: URLSearchParams) =>
      Promise.resolve({
        items: params.has("property")
          ? [{ text: "acme co", records: null }]
          : [
              { text: "Tenant", records: 48_210 },
              { text: "TraceLevel", records: 112 },
            ],
      }),
    );
    const user = userEvent.setup();
    renderAt("/explore/logs");
    const box = await screen.findByRole("combobox", { name: "Query" });

    await user.type(box, "Te");
    const names = await screen.findByRole("listbox", { name: "Properties" });

    expect(within(names).getByRole("option", { name: /^Tenant/ })).toHaveTextContent("48,210 lines");
    const asked = vi.mocked(api.logSuggestions).mock.lastCall?.[0];
    expect(asked?.get("prefix")).toBe("Te");
    expect(asked?.get("from")).not.toBeNull();

    await user.keyboard("{ArrowDown}{Enter}");
    expect(box).toHaveValue("Tenant:");

    const values = await screen.findByRole("listbox", { name: "Values of Tenant" });
    await user.click(within(values).getByRole("option", { name: "acme co" }));

    expect(box).toHaveValue('Tenant:"acme co" ');
    expect(vi.mocked(api.logSuggestions).mock.lastCall?.[0].get("property")).toBe("Tenant");

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("ConsoleExplore_QueryBar_ColoursTheTermsWhereTheServerLocatedThem", async () => {
    vi.mocked(api.parseExplore).mockResolvedValue({
      ...usable,
      terms: [
        { field: "attribute", op: ">", value: "2000", key: "Elapsed", start: 0, end: 12 },
        { field: "attribute", op: ":", value: "acme", key: "Tenant", start: 17, end: 28, negated: true },
      ],
      plain: false,
    });
    renderAt("/explore/logs?q=Elapsed%3E2000+AND+-Tenant%3Aacme");

    const colours = await screen.findByTestId("query-colours");
    await waitFor(() => expect(colours.querySelector(".ex-q-name")).toHaveTextContent("Elapsed"));

    expect(colours).toHaveTextContent("Elapsed>2000 AND -Tenant:acme");
    expect(colours.querySelector(".ex-q-op")).toHaveTextContent(">");
    expect(colours.querySelector(".ex-q-value")).toHaveTextContent("2000");
    expect(colours.querySelector(".ex-q-joint")).toHaveTextContent("AND");
    expect(colours.querySelector(".ex-q-name.neg")).toHaveTextContent("Tenant");
  });

  it("ConsoleExplore_TypingAfterTheQuery_KeepsItsColoursUntilTheNewTextIsRead", async () => {
    const user = userEvent.setup();
    renderAt("/explore/logs?q=service%3Apayments");
    const box = await screen.findByRole("combobox", { name: "Query" });
    const colours = screen.getByTestId("query-colours");
    await waitFor(() => expect(colours.querySelector(".ex-q-name")).toHaveTextContent("service"));
    vi.mocked(api.parseExplore).mockReturnValue(new Promise(() => undefined));

    await user.type(box, " time");

    expect(colours).toHaveTextContent("service:payments time");
    expect(colours.querySelector(".ex-q-value")).toHaveTextContent("payments");
  });

  it("ConsoleExplore_QueryWithNotInAdvanced_IsEditedInTheBarNotTheChips", async () => {
    localStorage.setItem("veyra.view", "advanced");
    vi.mocked(api.parseExplore).mockResolvedValue({
      ...usable,
      terms: [{ field: "service", op: ":", value: "orders", key: null, start: 4, end: 18, negated: true }],
      plain: false,
    });
    renderAt("/explore/logs?q=NOT+service%3Aorders");

    expect(await screen.findByText(/so it is edited in the bar above/)).toBeVisible();
    expect(screen.queryByRole("group", { name: "Filters" })).not.toBeInTheDocument();
  });

  it("ConsoleExplore_TypedQueryDoesNotParse_UnderlinesWhereBeforeItRuns", async () => {
    const user = userEvent.setup();
    renderAt("/explore/logs");
    const box = await screen.findByRole("combobox", { name: "Query" });
    vi.mocked(api.parseExplore).mockRejectedValue(
      new (await import("../../../api/client")).ApiError(400, "Expected a value.", {
        detail: "Expected a value after service:.",
        position: 8,
      }),
    );

    await user.type(box, "service:");

    expect(await screen.findByText(/At 9: Expected a value after service:\./)).toBeVisible();
    expect(box).toHaveAccessibleDescription(/At 9: Expected a value after service:\./);
    expect(screen.getByTestId("query-colours").querySelector(".ex-q.bad")?.textContent).toBe(" ");
    // Nothing runs until the person runs it.
    expect(screen.getByRole("status", { name: "Address" })).not.toHaveTextContent("q=");
  });

  it("ConsoleExplore_QueryRefused_SaysHowToAskAndNarrowsTheRange", async () => {
    const refusal = new (await import("../../../api/client")).ApiError(422, "Too many", {
      title: "This query would check 1,440,000 records one by one; the most is 150,000.",
      hints: [
        "Narrow the range to the last 2 hours.",
        "Ask an Admin to index the property Elapsed on Settings → Logs.",
      ],
      rangeSeconds: 7200,
    });
    vi.mocked(api.searchLogs).mockRejectedValue(refusal);
    vi.mocked(api.summarizeLogs).mockRejectedValue(refusal);
    const user = userEvent.setup();
    renderAt("/explore/logs?q=Elapsed%3E2000&range=7d");

    const refused = await screen.findByRole("alert", { name: "The query was refused" });

    expect(refused).toHaveTextContent("This query would check 1,440,000 records one by one");
    expect(within(refused).getByText("Ask an Admin to index the property Elapsed on Settings → Logs.")).toBeVisible();
    expect(screen.getByText("The query was refused, so nothing was read.")).toBeVisible();

    await user.click(within(refused).getByRole("link", { name: "Narrow to the last 2 hours" }));

    const address = screen.getByRole("status", { name: "Address" });
    expect(address).toHaveTextContent("q=Elapsed%3E2000");
    expect(address).not.toHaveTextContent("range=7d");
    const params = new URLSearchParams(address.textContent?.split("?")[1] ?? "");
    expect(Date.parse(params.get("to") ?? "") - Date.parse(params.get("from") ?? "")).toBe(7_200_000);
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
    ["the inspector's correlation", "Trace", "web-02"],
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

  it("ConsoleExplore_EditorOnLogs_OffersAnAlertOnTheQuery", async () => {
    const editor = {
      state: {
        status: "signedIn",
        session: { id: "1", email: "e@example.com", displayName: "Eve", role: "Editor", timeZone: "UTC", look: null },
      },
    } as unknown as SessionValue;
    render(
      <SessionContext value={editor}>
        <MemoryRouter initialEntries={["/explore/logs?q=service%3Apayments%20level%3E%3Derror"]}>
          <Routes>
            <Route path="/explore/:signal" element={<ConsoleExplore />} />
          </Routes>
        </MemoryRouter>
      </SessionContext>,
    );

    // A rule on the query starts from it (ADR 0060).
    expect(await screen.findByRole("link", { name: "Alert on this" })).toHaveAttribute(
      "href",
      "/alerts/log-rules/new?q=service%3Apayments+level%3E%3Derror",
    );
  });

  it("ConsoleExplore_ViewerOnLogs_OffersNoAlert", async () => {
    renderAt("/explore/logs?q=service%3Apayments");

    await screen.findByRole("button", { name: /^Export/ });
    expect(screen.queryByRole("link", { name: "Alert on this" })).toBeNull();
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
