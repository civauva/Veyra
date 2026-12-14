import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Link, useLocation, useSearchParams } from "react-router";

import type { LogEntry, LogQueryStage, LogQueryTerm, LogSummary, Severity } from "../../../api/types";
import { useShell } from "../../../app/shellContext";
import { sliceHref } from "../../../time/sliceHref";
import { logSentence, windowWords } from "../../../explore/sentences";
import type { TabCount } from "../../../explore/useExploreCounts";
import { formatClock, formatCount, formatTime } from "../../../logs/format";
import { levelName, levelWord } from "../../../logs/levelWords";
import { bucketWindow, filtersFromUrl } from "../../../logs/logFilters";
import { addTerm, replaceTerm, termText } from "../../../logs/queryText";
import { narrowHref } from "../../../logs/queryRefusal";
import { QueryRefused } from "../../../logs/QueryRefused";
import { useLogSearch } from "../../../logs/useLogSearch";
import { useAssistantPage } from "../../../assistant";
import { HelpTip } from "../../../ui/HelpTip";
import { SensitiveText } from "../../../ui/HiddenValue";
import type { Lead, LeadOf, TimeMoment } from "../../../ui/instruments";
import { useKeptSimple, useViewMode } from "../../../ui/ViewToggle";
import { LogFilters, Volume } from "../ConsoleLogs";
import { ExploreEventTypes } from "./ExploreEventTypes";
import { ExploreGroups } from "./ExploreGroups";
import { ExploreLine } from "./ExploreLine";
import { logsAssistant } from "./ExploreLogs.assistant";

/** How many lines the Simple view lists: a short list, read as such from the server (ADR 0058). */
const shortList = 5;

/** Props for {@link ExploreLogs}. */
export interface ExploreLogsProps {
  /** The query's terms as the server parsed them. */
  terms: LogQueryTerm[];
  /** Whether every term is ANDed plainly, so the chips can show and edit the query (ADR 0060). */
  plain: boolean;
  /**
   * What the query counts after its `|`, such as `count by Tenant` (ADR 0060 section 8); null without one. With one,
   * the groups take the volume's place, and Simple shows them instead of the lines.
   */
  stage?: LogQueryStage | null;
  /**
   * Runs another query.
   *
   * @param next - The query.
   */
  run(next: string): void;
  /**
   * Tells Explore the tab's count, the total the histogram counts, once it is read; null when the read failed.
   *
   * @param count - The count.
   */
  onCount(count: TabCount): void;
  /** The place in the query's card where the filters go (VEY-238); null or left out to draw them first in the tab. */
  filterSlot?: HTMLElement | null;
}

/**
 * Explore's Logs tab (ADR 0058). Simple says in one sentence how many lines match and how many are errors, shows the
 * volume, and lists the five newest, each opening where it stands. Advanced lists every line a page at a time in the
 * same place, each opening where it stands with everything it carries and its trace's records; puts the chips in the
 * query's card; and switches the list between the lines and their event types (VEY-238). The volume's legend is the
 * levels, each opening its own. There is no inspector beside the list.
 *
 * @param props - The terms, how to run another query, where the count goes, and where the filters go.
 */
export function ExploreLogs({ terms, plain, stage = null, run, onCount, filterSlot = null }: ExploreLogsProps) {
  const [mode] = useViewMode();
  const [params, setParams] = useSearchParams();
  const { pathname } = useLocation();
  const { status, time } = useShell();
  const filters = filtersFromUrl(params);
  const simple = mode === "simple";
  // Live follows only a range that ends now; useLogSearch leaves a window of its own as it is.
  const search = useLogSearch(filters, time?.live ?? false, status.environment, simple ? shortList : undefined);
  const fresh = search.counting ? null : search.summary;
  // While Live counts again every few seconds, the last counts of the same query stay instead of "Counting…".
  const readKey = `${filters.query}|${filters.around ?? ""}|${status.environment ?? ""}|${mode}`;
  const [kept, setKept] = useState<{ key: string; summary: LogSummary } | null>(null);

  if (fresh && (kept?.key !== readKey || kept.summary !== fresh)) {
    setKept({ key: readKey, summary: fresh });
  }

  const summary = fresh ?? (search.following && kept?.key === readKey ? kept.summary : null);
  const failed = search.error !== null && summary === null && !search.loading;

  useAssistantPage(logsAssistant, summary, null);

  useEffect(() => {
    if (summary) {
      onCount({ count: summary.total, more: false, bound: null });
    } else if (failed) {
      onCount(null);
    }
  }, [onCount, summary, failed]);

  /** Where a bar of the volume leads: its slice of the window, with the query and the rest of the view kept (VEY-180). */
  const slice: LeadOf<TimeMoment> = (moment) => {
    const bucket = search.summary?.buckets[moment.index];

    return bucket && search.summary
      ? {
          href: sliceHref(pathname, bucketWindow(bucket.start, search.summary.bucketSeconds, search.to), params),
          says: "Click to show only this slice",
        }
      : null;
  };

  /** Where a level of the volume's legend leads: the query with that level in the place of the one it names. */
  const level = (severity: Severity): Lead => {
    const existing = terms.find((one) => one.field === "level");
    const term = termText("level", levelWord[severity]);
    const next = new URLSearchParams(params);
    next.set("q", existing ? replaceTerm(filters.query, existing, term) : addTerm(filters.query, term));
    next.delete("around");

    return {
      href: `${pathname}?${next.toString()}`,
      says: `Click to show only ${levelName[severity].toLowerCase()} lines`,
    };
  };

  // Advanced switches one card between the lines and the templates they were written from (ADR 0060 section 6).
  const listed = !simple && !stage && !search.refusal;
  const showTypes = listed && params.get("list") === "types";
  const switcher = listed ? <ListSwitch types={showTypes} total={summary?.total ?? null} /> : undefined;
  const chips = !simple && !search.refusal && (
    <div className="as-part-frame" data-assistant-part="filters">
      <LogFilters search={search} filters={filters} terms={terms} plain={plain} run={run} />
    </div>
  );

  function around(entry: LogEntry) {
    setParams(
      (current) => {
        const changed = new URLSearchParams(current);
        changed.set("around", entry.timestamp);

        return changed;
      },
      { replace: true },
    );
  }

  /** Narrows the query to a trace's records, in the place of a trace it names already. */
  function toTrace(traceId: string) {
    const existing = terms.find((one) => one.field === "trace");
    const term = termText("trace", traceId);

    run(existing ? replaceTerm(filters.query, existing, term) : addTerm(filters.query, term));
  }

  const window = filters.around
    ? `in the minute either side of ${formatTime(filters.around)}`
    : windowWords(search.from, search.to, new Date());

  return (
    <section className="ex-logs" aria-label="Logs">
      {/* The filters sit with the query they edit, in its card; drawn first here only when there is no card. */}
      {chips && (filterSlot ? createPortal(chips, filterSlot) : chips)}

      {/* Simple says one thing: with a count, the groups' sentence is it, unless the lines themselves were refused. */}
      {!(stage && simple && !failed) && (
        <p className="ex-sentence" aria-live="polite">
          {summary
            ? logSentence(summary.total, summary.errors, window, filters.query.trim() !== "")
            : failed
              ? search.refusal
                ? "The query was refused, so nothing was read."
                : "The lines could not be counted."
              : "Counting the lines…"}
        </p>
      )}

      {search.refusal ? (
        <QueryRefused
          refusal={search.refusal}
          narrowHref={narrowHref(search.refusal.rangeSeconds, search.to, pathname, params)}
          buttonClass="cn-button"
        />
      ) : (
        search.error && (
          <p className="cn-error" role="alert">
            Could not search: {search.error}
          </p>
        )
      )}

      {/* A count takes the volume's place: its chart is the lines over the range, counted by its fields. */}
      {stage && <ExploreGroups stage={stage} />}

      {/* A refused query read nothing: no volume, no lines, and no totals stand for it. */}
      {!stage && !search.refusal && (
        <div className="as-part-frame" data-assistant-part="volume">
          <Volume summary={search.summary} slice={slice} level={level} />
        </div>
      )}

      {/* Simple is short: with a count, the groups are its list, and each opens its lines. */}
      {showTypes && <ExploreEventTypes terms={terms} switcher={switcher} />}

      {!search.refusal && !(stage && simple) && !showTypes && (
        <Lines
          switcher={switcher}
          items={simple ? search.items.slice(0, shortList) : search.items}
          total={summary?.total ?? null}
          loading={search.loading}
          terms={terms}
          simple={simple}
          window={{ from: search.from.toISOString(), to: search.to.toISOString() }}
          note={
            filters.around
              ? `± 1 minute around ${formatTime(filters.around)}`
              : `${formatClock(search.from)} – ${formatClock(search.to)}`
          }
          paging={{ hasMore: search.hasMore, loadingMore: search.loadingMore, onMore: search.loadMore }}
          onAround={around}
          onSearch={run}
          onTrace={toTrace}
        />
      )}
    </section>
  );
}

/** Props for {@link Lines}. */
interface LinesProps {
  /** The lines: the five newest in Simple, every one loaded so far in Advanced. */
  items: LogEntry[];
  /** How many match in all; null while counting. */
  total: number | null;
  /** Whether they are still being read. */
  loading: boolean;
  /** The query's terms, whose attributes an opened line shows first. */
  terms: LogQueryTerm[];
  /** Whether the Simple view shows the short list. */
  simple: boolean;
  /** The searched window, for an opened line's trace records. */
  window: { from: string; to: string };
  /** The window in words, beside the count in Advanced. */
  note: string;
  /** Advanced's pages: whether more are left, whether one is loading, and how to load the next. */
  paging: { hasMore: boolean; loadingMore: boolean; onMore(): void };
  /** Opens the lines around one. */
  onAround(entry: LogEntry): void;
  /** Runs a query. */
  onSearch(query: string): void;
  /** Narrows the query to a trace's records. */
  onTrace(traceId: string): void;
  /** The switch to the event types, in the card's head in Advanced; left out for the plain heading. */
  switcher?: ReactNode;
}

/**
 * The lines: Simple's short list of the five newest, or Advanced's every line a page at a time. Each opens where it
 * stands; in Advanced with everything it carries and its trace's records.
 */
function Lines(props: LinesProps) {
  const { items, total, loading, terms, simple, window, note, paging, onAround, onSearch, onTrace, switcher } = props;
  const [, setMode] = useViewMode();
  const kept = useKeptSimple();
  const [openId, setOpenId] = useState<number | null>(null);

  /** Opens a record of an opened line's trace where it stands, when the list holds it. */
  function open(entry: LogEntry): boolean {
    if (!items.some((item) => item.id === entry.id)) {
      return false;
    }

    setOpenId(entry.id);
    document.getElementById(`ex-line-${entry.id}`)?.scrollIntoView({ block: "nearest" });

    return true;
  }

  return (
    <section className="cn-card ex-lines" aria-labelledby="ex-lines" data-assistant-part="lines">
      <header>
        <h2 id="ex-lines" className={switcher ? "visually-hidden" : undefined}>
          Lines
        </h2>
        {switcher}
        <HelpTip label="Lines">
          The newest lines the query matches. Open one to read it where it stands: what it says, what matters about it,
          its request, its service, and the lines around it. In Advanced every line is listed a page at a time, and an
          opened one shows its exception, its stack trace, every attribute, and the other records of its trace.
        </HelpTip>
        {simple ? (
          total !== null &&
          total > items.length && (
            <span className="cn-meta">
              {items.length} newest of {formatCount(total)}
            </span>
          )
        ) : (
          <span className="cn-meta">
            {total === null ? note : `${items.length.toLocaleString("en")} of ${formatCount(total)} · ${note}`}
          </span>
        )}
      </header>
      {items.length === 0 ? (
        <p className="cn-empty">{loading ? "Searching…" : "No line matches this query in the range."}</p>
      ) : (
        <div className="cn-table-scroll ex-lines-scroll">
          <table className="cn-table cn-events-table ex-lines-table">
            <thead>
              <tr>
                <th scope="col">Time ↓</th>
                <th scope="col">Level</th>
                <th scope="col">Service</th>
                <th scope="col">Message</th>
                <th scope="col" className="wide advanced-only">
                  Host
                </th>
                <th scope="col" className="wide advanced-only">
                  Trace
                </th>
              </tr>
            </thead>
            <tbody>
              {items.flatMap((item) => {
                const isOpen = item.id === openId;
                const toggle = () => setOpenId(isOpen ? null : item.id);
                const rows = [
                  <tr
                    key={item.id}
                    id={`ex-line-${item.id}`}
                    className={isOpen ? "chosen" : undefined}
                    onClick={toggle}
                  >
                    <td className="mono">
                      <button
                        type="button"
                        className="cn-row-pick"
                        aria-expanded={isOpen}
                        onClick={(event) => {
                          event.stopPropagation();
                          toggle();
                        }}
                      >
                        {formatTime(item.timestamp)}
                      </button>
                    </td>
                    <td>
                      <span className={`cn-level ${item.severity.toLowerCase()}`}>{levelName[item.severity]}</span>
                    </td>
                    <td>{item.serviceName}</td>
                    <td className="cn-events-message">
                      <SensitiveText value={item.body} />
                    </td>
                    <td className="wide advanced-only">
                      {item.hostName ?? item.resourceAttributes["host.name"] ?? "—"}
                    </td>
                    <td className="wide mono advanced-only">{item.traceId ? item.traceId.slice(0, 8) : "—"}</td>
                  </tr>,
                ];

                if (isOpen) {
                  rows.push(
                    <tr key={`${item.id}-open`} className="ex-line-row">
                      <td colSpan={6}>
                        <ExploreLine
                          entry={item}
                          terms={terms}
                          window={window}
                          onAround={() => onAround(item)}
                          onSearch={onSearch}
                          onTrace={onTrace}
                          onOpen={open}
                        />
                      </td>
                    </tr>,
                  );
                }

                return rows;
              })}
            </tbody>
          </table>
        </div>
      )}
      {simple
        ? !kept &&
          total !== null &&
          total > items.length && (
            <footer>
              <span>The rest, with the totals by level and every attribute, are in Advanced.</span>
              <button type="button" className="link-button" onClick={() => setMode("advanced")}>
                Every line →
              </button>
            </footer>
          )
        : items.length > 0 && (
            <footer>
              <span>Pages come from the server</span>
              {paging.hasMore && (
                <button type="button" className="link-button" onClick={paging.onMore} disabled={paging.loadingMore}>
                  {paging.loadingMore ? "Loading…" : "Load older →"}
                </button>
              )}
            </footer>
          )}
    </section>
  );
}

/** Props for {@link ListSwitch}. */
interface ListSwitchProps {
  /** Whether the event types are the open list. */
  types: boolean;
  /** How many lines match, beside their name; null while counting. */
  total: number | null;
}

/**
 * Switches Advanced's one list card between the lines and the event types they were written from (VEY-238). The
 * choice is in the address as `list=types`, so Back returns to it.
 *
 * @param props - Which list is open, and how many lines match.
 */
function ListSwitch({ types, total }: ListSwitchProps) {
  const [params] = useSearchParams();
  const { pathname } = useLocation();
  const to = (list: string | null) => {
    const next = new URLSearchParams(params);

    if (list === null) {
      next.delete("list");
    } else {
      next.set("list", list);
    }

    next.delete("typesAll");

    return `${pathname}?${next.toString()}`;
  };

  return (
    <nav className="ex-switch" aria-label="List">
      <Link to={to(null)} aria-current={types ? undefined : "true"}>
        Lines{total !== null && <small>{formatCount(total)}</small>}
      </Link>
      <Link to={to("types")} aria-current={types ? "true" : undefined}>
        Event types
      </Link>
    </nav>
  );
}
