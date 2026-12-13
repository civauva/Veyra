import { useEffect, useState } from "react";
import { Navigate, useLocation, useSearchParams } from "react-router";

import type { ExploreSignal, TracesSummary } from "../../../api/types";
import { useShell, type ShellTime } from "../../../app/shellContext";
import { absorbLogFilters, exploreSignals, signalNames, switchTab } from "../../../explore/exploreAddress";
import { traceSentence, windowWords } from "../../../explore/sentences";
import { useExploreCounts, type TabCount } from "../../../explore/useExploreCounts";
import { useExploreParse } from "../../../explore/useExploreParse";
import { removeTerm } from "../../../logs/queryText";
import { useMayView } from "../../../session/useMayView";
import { ScreenBar } from "../../../ui/ScreenBar";
import { useViewMode } from "../../../ui/ViewToggle";
import { QueryProblemLine } from "../ConsoleLogs";
import { ConsoleMetrics } from "../metrics/ConsoleMetrics";
import { ConsoleTraces } from "../traces/ConsoleTraces";
import { ExploreLogs } from "./ExploreLogs";
import { ExploreQueryBar } from "./ExploreQueryBar";
import { ExploreTabs } from "./ExploreTabs";
import { RefusedTab } from "./RefusedTab";
import { metricScope } from "./metricScope";
import "./explore.css";

/** The last 24 hours, for a screen drawn outside a shell, as in a component test. */
function lastDay(): { from: string; to: string } {
  const to = new Date();

  return { from: new Date(to.getTime() - 86_400_000).toISOString(), to: to.toISOString() };
}

/**
 * The window the tabs are counted in, worked out once for each query and range, so counting does not start again on
 * every render as "now" moves.
 *
 * @param time - The shell's time, or nothing outside a shell.
 * @param key - The query and the range in the address.
 * @returns The window, as ISO instants.
 */
function useHeldWindow(time: ShellTime | undefined, key: string): { from: string; to: string } {
  const [held, setHeld] = useState(() => ({ key, window: time?.window() ?? lastDay() }));

  if (held.key !== key) {
    const next = { key, window: time?.window() ?? lastDay() };

    setHeld(next);

    return next.window;
  }

  return held.window;
}

/**
 * Counts the shell's refreshes while the range ends now, so what is read for it is read again (ADR 0022).
 *
 * @param time - The shell's time, or nothing outside a shell.
 * @param moving - Whether the range ends now, as a preset does; a picked window stays.
 * @returns How many refreshes have passed.
 */
function useRefreshTick(time: ShellTime | undefined, moving: boolean): number {
  const [tick, setTick] = useState(0);
  const every = time?.refreshMs ?? null;

  useEffect(() => {
    if (!moving || every === null) {
      return undefined;
    }

    const timer = window.setInterval(() => setTick((value) => value + 1), every);

    return () => window.clearInterval(timer);
  }, [moving, every]);

  return tick;
}

/**
 * The open tab, from the address: `/explore/logs`, `/explore/traces`, or `/explore/metrics`.
 *
 * @param pathname - The address's path.
 * @returns The tab.
 */
function signalOf(pathname: string): ExploreSignal {
  return exploreSignals.find((signal) => pathname.endsWith(`/${signal}`)) ?? "logs";
}

/**
 * Console's Explore (ADR 0058): logs, traces, and metrics as one screen under one query bar. The server parses the
 * query once for every signal and says which terms a signal cannot use and why; a tab that cannot use the query is
 * greyed with that reason instead of ignoring the term. Switching tabs keeps the query and the time range, and the
 * whole view is in the address. The open tab reads first and the others are counted after it.
 *
 * Older links to the Log explorer carried their filters as parameters of their own; Explore writes them as terms of
 * its one query before anything reads, so they show in the bar, stay when the tab switches, and the logs read once.
 */
export function ConsoleExplore() {
  const { pathname, hash } = useLocation();
  const [params] = useSearchParams();
  const absorbed = signalOf(pathname) === "logs" ? absorbLogFilters(params) : null;

  return absorbed ? <Navigate replace to={`${pathname}?${absorbed.toString()}${hash}`} /> : <ExploreScreen />;
}

/** Explore itself, once its address holds only its own parameters. */
function ExploreScreen() {
  const [mode] = useViewMode();
  const { pathname } = useLocation();
  const [params, setParams] = useSearchParams();
  const { status, time } = useShell();
  const signal = signalOf(pathname);
  const query = params.get("q") ?? "";
  const parse = useExploreParse(query);
  const mayLogs = useMayView("logs");
  const mayTraces = useMayView("traces");
  const mayMetrics = useMayView("metrics");
  const shown = exploreSignals.filter(
    (each) => (each === "logs" && mayLogs) || (each === "traces" && mayTraces) || (each === "metrics" && mayMetrics),
  );
  // The open tab puts its filters in the query's card, where they sit with the query they edit.
  const [filterSlot, setFilterSlot] = useState<HTMLDivElement | null>(null);
  const [openCount, setOpenCount] = useState<{ for: string; count: TabCount }>({ for: "", count: "counting" });
  const timeKey = [query, params.get("range"), params.get("from"), params.get("to")].join("|");
  const tick = useRefreshTick(time, params.get("from") === null && params.get("to") === null);
  // A range that ends now moves on each refresh, so the other tabs are counted again in the moved window; the open tab
  // counts with its own list.
  const window = useHeldWindow(time, `${timeKey}|${tick}`);
  const countKey = `${signal}|${timeKey}|${status.environment ?? ""}|${mode}`;
  const usable = (each: ExploreSignal) => parse.signals?.[each].usable ?? false;
  const counted = shown.filter((each) => parse.signals !== null && usable(each));
  const counts = useExploreCounts(
    parse.signals === null
      ? null
      : { query, from: window.from, to: window.to, environment: status.environment, simple: mode === "simple" },
    signal,
    counted,
    signal === "metrics" || !usable(signal) || openCount.for === countKey,
  );

  /** Runs a query: it goes into the address, so a link or a reload shows the same search. */
  function run(next: string) {
    const changed = new URLSearchParams(params);
    const trimmed = next.trim();

    if (trimmed) {
      changed.set("q", trimmed);
    } else {
      changed.delete("q");
    }

    changed.delete("around");
    setParams(changed, { replace: true });
  }

  /**
   * Takes the open tab's count from the tab, which reads it with its list. The same count again leaves the state as it
   * is, so a tab that tells it after every render does not render the screen again.
   */
  function tell(count: TabCount) {
    setOpenCount((current) =>
      current.for === countKey && JSON.stringify(current.count) === JSON.stringify(count)
        ? current
        : { for: countKey, count },
    );
  }

  function tellTraces(summary: TracesSummary | null, failed: boolean) {
    if (summary) {
      tell({
        count: summary.traces,
        more: summary.newestRead != null,
        // The figures say how many of the newest traces they were counted among (ADR 0057).
        bound: summary.newestRead ?? null,
      });
    } else if (failed) {
      tell(null);
    }
  }

  const tabCounts: Partial<Record<ExploreSignal, TabCount>> = {
    ...counts,
    [signal]: openCount.for === countKey ? openCount.count : signal === "metrics" ? null : "counting",
  };
  const use = parse.signals?.[signal] ?? null;

  return (
    <main className="cn-screen ex" data-view={mode}>
      <ScreenBar trail={[{ label: "Explore", to: switchTab("logs", params) }, { label: signalNames[signal] }]} view />
      <div className="cn-head ex-head">
        <div>
          <h1>Explore</h1>
          <p>One query for logs, traces, and metrics. The server reads it for each, and says when one cannot.</p>
        </div>
      </div>

      <ExploreQueryBar
        query={query}
        signal={signal}
        run={run}
        terms={parse.terms}
        problem={parse.problem}
        window={window}
        filtersRef={setFilterSlot}
      />
      {parse.problem && <QueryProblemLine problem={parse.problem} />}

      <ExploreTabs shown={shown} open={signal} signals={parse.signals} counts={tabCounts} params={params} />

      {!shown.includes(signal) ? (
        <p className="cn-empty ex-none">Your teams do not open {signalNames[signal].toLowerCase()}.</p>
      ) : parse.problem ? null : use === null ? (
        <p className="cn-empty ex-none">Reading the query…</p>
      ) : !use.usable ? (
        <RefusedTab
          signal={signal}
          query={query}
          refusals={use.refusals}
          onRemove={(refusal) => run(removeTerm(query, refusal))}
        />
      ) : signal === "logs" ? (
        <ExploreLogs
          terms={parse.terms}
          plain={parse.plain}
          stage={parse.stage}
          run={run}
          onCount={tell}
          filterSlot={filterSlot}
        />
      ) : signal === "traces" ? (
        <ConsoleTraces
          embedded
          filterSlot={filterSlot}
          onSummary={tellTraces}
          sentence={(summary, from, to) =>
            summary
              ? traceSentence(
                  summary.traces,
                  summary.failed,
                  windowWords(from, to, new Date()),
                  query.trim() !== "",
                  summary.newestRead != null,
                )
              : "Counting the requests…"
          }
        />
      ) : (
        <ConsoleMetrics embedded scope={metricScope(parse.terms)} filterSlot={filterSlot} />
      )}
    </main>
  );
}
