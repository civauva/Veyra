import { useState, type FormEvent } from "react";
import { useNavigate, useSearchParams } from "react-router";

import { HelpTip } from "../ui/HelpTip";
import { ScreenBar } from "../ui/ScreenBar";
import { useShell } from "../app/shellContext";
import { carryTime } from "../time/carryTime";
import { formatCount } from "../logs/format";
import { bandPick, PickChip, usePick } from "../ui/instruments";
import "../logs/logs.css";
import { DurationChart } from "./DurationChart";
import { TraceFilterPanel } from "./TraceFilterPanel";
import { filtersFromSearch, filtersToSearch, isTraceId, traceWindow, type TraceFilters } from "./traceFilters";
import { boxWords } from "./traceWords";
import "./traces.css";
import { TraceTable } from "./TraceTable";
import { useTraceList } from "./useTraceList";

/**
 * The trace list (ADR 0014, VEY-27 mockups): a chart of every trace of the window by duration, and the traces one row
 * each, newest first. Filters live in the address, so a view can be linked. The environment is the one chosen in the
 * top bar.
 */
export function TracesScreen() {
  const [searchParams, setSearchParams] = useSearchParams();
  const filters = filtersFromSearch(searchParams);
  const { status } = useShell();
  const navigate = useNavigate();
  const [filtersOpen, setFiltersOpen] = useState(false);
  // A box drawn on the chart is a pick (ADR 0058): it narrows the list on the server and never the shared range. One
  // drawn in another range leaves the address; a preset's window is placed at the time the page opened.
  const [openedAt] = useState(() => new Date());
  const shown = traceWindow(filters, openedAt);
  const { pick, setPick, clear, asRange } = usePick(bandPick, "box", {
    within: { from: shown.from.toISOString(), to: shown.to.toISOString() },
  });
  const list = useTraceList(filters, status.environment, { box: pick });
  const { from, to } = traceWindow(filters, list.now);
  const p95 = list.durations?.p95Ms ?? null;
  const points = list.durations?.points ?? [];

  function apply(next: TraceFilters) {
    setSearchParams((current) => {
      const changed = filtersToSearch(next);
      const box = current.get("box");

      // The box stays while other filters change; it leaves with the range, as usePick drops one outside it.
      if (box !== null) {
        changed.set("box", box);
      }

      return changed;
    });
  }

  const slowest = Math.max(1, ...(list.items ?? []).map((item) => item.durationMs));
  const active = [
    filters.show !== "all",
    filters.services.length > 0,
    filters.minMs !== null || filters.maxMs !== null,
    filters.attributes.length > 0,
    filters.query.trim() !== "",
  ].filter(Boolean).length;

  return (
    <main className="traces">
      <ScreenBar trail={[{ label: "Traces" }]} view />
      <h1 className="visually-hidden">Traces</h1>
      <TraceFilterPanel
        filters={filters}
        onChange={apply}
        services={list.services}
        failedCount={list.durations?.failed ?? null}
        slowCount={p95 === null ? null : (list.durations?.slow ?? null)}
        from={from}
        to={to}
        open={filtersOpen}
        onClose={() => setFiltersOpen(false)}
      />

      <div className="traces-main" aria-busy={list.loading}>
        <header className="traces-head">
          <div>
            <h2>Traces</h2>
            <p>Requests and jobs, one row per trace from its first span. Click a dot or a row to open it.</p>
          </div>
          <TraceSearch
            key={filters.name}
            name={filters.name}
            onName={(name) => apply({ ...filters, name })}
            onTrace={(traceId) => void navigate(`/traces/${traceId.toLowerCase()}`)}
          />
          <button
            type="button"
            className="button toolbar-filters"
            aria-expanded={filtersOpen}
            onClick={() => setFiltersOpen(true)}
          >
            Filters{active > 0 && ` · ${active}`}
          </button>
        </header>

        {/* A link from Console's Explore may carry its query (ADR 0058); the server applies it, so it shows. */}
        {filters.query.trim() && (
          <p className="trace-query" role="group" aria-label="Query">
            <span>Query</span> <code>{filters.query.trim()}</code>{" "}
            <button
              type="button"
              className="link-button"
              aria-label="Clear the query"
              onClick={() => apply({ ...filters, query: "" })}
            >
              Clear
            </button>
          </p>
        )}

        {list.error && (
          <p className="explorer-error" role="alert">
            {list.error}
          </p>
        )}

        <section className="traces-chart" aria-labelledby="traces-chart-title">
          <div className="traces-chart-top">
            <div className="traces-chart-title">
              <h3 id="traces-chart-title" className="section-title">
                Duration of each trace
              </h3>
              <HelpTip label="Duration of each trace">
                Each dot is a trace of the window: when it started, and how long it took on a logarithmic scale. Red
                ones failed and amber ones are slower than the 95th percentile, the slowest 5%; all of those are drawn,
                with up to 1,500 of the rest. Drag a box to pick traces by time and duration, or click a dot to open
                one.
              </HelpTip>
            </div>
            {pick ? (
              <PickChip label={boxWords(pick)} onClear={clear} onUseAsRange={asRange} />
            ) : (
              <span className="filter-note">Drag across the chart to pick traces by time and duration.</span>
            )}
            <span className="traces-legend" aria-hidden="true">
              <span>
                <i className="dc-ok" />
                ok
              </span>
              <span>
                <i className="dc-slow" />
                slower than p95
              </span>
              <span>
                <i className="dc-failed" />
                failed
              </span>
            </span>
          </div>
          <DurationChart
            points={points}
            p95Ms={p95}
            read={list.durations?.read ?? 0}
            failed={list.durations?.failed ?? 0}
            slow={list.durations?.slow ?? 0}
            from={from}
            to={to}
            picked={pick}
            onPick={setPick}
            href={(point) => carryTime(`/traces/${point.traceId}?at=${encodeURIComponent(point.start)}`, searchParams)}
          />
          {list.durations && list.durations.read >= list.durations.maxRead && (
            <p className="filter-note">
              The chart shows the newest {formatCount(list.durations.maxRead)} traces of the window.
            </p>
          )}
        </section>

        {list.items !== null && list.items.length === 0 && !list.error && (
          <p className="explorer-empty">
            No traces match. Widen the time range or remove a filter. Traces arrive over OTLP from the OpenTelemetry
            SDKs; the setup is in <code>docs/integrations</code>.
          </p>
        )}

        {list.items !== null && list.items.length > 0 && (
          <TraceTable items={list.items} slowestMs={slowest} p95Ms={p95} />
        )}

        <footer className="explorer-footer">
          <span>
            {list.items === null
              ? "Loading traces…"
              : `${formatCount(list.items.length)} traces · ${filters.order === "worst" ? "worst first" : "newest first"}`}
          </span>
          {list.hasOlder && (
            <button type="button" className="link-button" onClick={list.loadOlder} disabled={list.loading}>
              Show older traces
            </button>
          )}
        </footer>
      </div>
    </main>
  );
}

/** Props for {@link TraceSearch}. */
interface TraceSearchProps {
  /** The name filter now. */
  name: string;
  /** Called with a name to filter by. */
  onName: (name: string) => void;
  /** Called with a trace ID to open. */
  onTrace: (traceId: string) => void;
}

/** One box for both: a pasted trace ID opens the trace, anything else filters by name. */
function TraceSearch({ name, onName, onTrace }: TraceSearchProps) {
  const [draft, setDraft] = useState(name);

  function submit(event: FormEvent) {
    event.preventDefault();
    const text = draft.trim();

    if (isTraceId(text)) {
      onTrace(text);
    } else {
      onName(text);
    }
  }

  return (
    <form role="search" className="search traces-search" onSubmit={submit}>
      <span className="search-icon" aria-hidden="true">
        ⌕
      </span>
      <input
        type="search"
        aria-label="Trace ID or name"
        placeholder="Trace ID or name"
        value={draft}
        onChange={(event) => {
          setDraft(event.target.value);

          if (event.target.value === "" && name !== "") {
            onName("");
          }
        }}
      />
      <span className="search-hint">Enter</span>
    </form>
  );
}
