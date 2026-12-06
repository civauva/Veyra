import { api } from "../../api/client";
import type { BlockingEpisode, Deadlock, MetricRange } from "../../api/types";
import { formatClockTime } from "../metricFormat";
import { rangeSearch, rangeWords } from "../metricRange";
import { useMetricData } from "../useMetricData";
import { PanelHead } from "./helpNames";
import { liveAtHref } from "./leads";
import { clock, programName } from "./liveFormat";
import { SensitiveText } from "../../ui/HiddenValue";
import { DataTable, type TableColumn } from "../../ui/instruments";

/** Props for {@link BlockingTab}. */
export interface BlockingTabProps {
  /** The engine. */
  engine: string;
  /** The server. */
  server: string;
  /** The range. */
  range: MetricRange;
  /** Whether the Advanced view is on. */
  advanced: boolean;
}

/** The episodes' columns in the Simple view: when, and what happened in a sentence, which opens Live then. */
const episodeColumns: TableColumn<BlockingEpisode>[] = [
  { key: "start", title: "Began", sortable: false, cell: (episode) => formatClockTime(episode.start) },
  { key: "summary", title: "What happened", sortable: false, main: true, cell: (episode) => episode.summary },
];

/** The Advanced view adds the head blocker, its statement, and how many waited how long. */
const episodeDetailColumns: TableColumn<BlockingEpisode>[] = [
  ...episodeColumns,
  {
    key: "head",
    title: "Head blocker",
    sortable: false,
    priority: 2,
    cell: (episode) => (
      <>
        Session {episode.head} ({episode.sleeping ? "sleeping, open transaction" : "running"})
        <small className="live-line faint">
          {programName(episode.program)}
          {episode.host ? ` · ${episode.host}` : ""}
        </small>
      </>
    ),
  },
  {
    key: "waiting",
    title: "Waiting at most",
    sortable: false,
    align: "end",
    priority: 3,
    cell: (episode) => episode.mostWaiting,
  },
  {
    key: "longest",
    title: "Longest wait",
    sortable: false,
    align: "end",
    priority: 2,
    cell: (episode) => (
      <span className={`live-time ${episode.longestWaitSeconds >= 60 ? "bad" : "warn"}`}>
        {clock(episode.longestWaitSeconds)}
      </span>
    ),
  },
  {
    key: "statement",
    title: "Its statement",
    sortable: false,
    priority: 3,
    // The episode keeps the head blocker's text, not its query hash, so the statement cannot open its page yet.
    cell: (episode) => (
      <>
        {episode.headName}
        <small className="live-text-plain">
          <SensitiveText value={episode.headText} />
        </small>
      </>
    ),
  },
];

/**
 * A SQL Server's Blocking tab (ADR 0020, area 5): the blocking episodes and deadlocks over the range, each in the shared
 * table (ADR 0058). The Simple view tells each as a sentence; the Advanced view adds the head blocker's statement and
 * each deadlock's sessions, statements, and locked resources. An episode opens the Live tab at the moment it began, a
 * deadlock at the moment it happened, keeping the range.
 */
export function BlockingTab({ engine, server, range, advanced }: BlockingTabProps) {
  const { data, error } = useMetricData(`blocking-${engine}-${server}-${range}`, (signal) =>
    api.databaseBlocking(engine, server, range, signal),
  );

  if (!data) {
    return error ? (
      <p className="metrics-error" role="alert">
        Blocking could not be loaded: {error}
      </p>
    ) : (
      <p className="metrics-empty">Reading blocking…</p>
    );
  }

  // The tab is given its range; Live opens with the same one.
  const current = new URLSearchParams(rangeSearch(range));
  const liveAt = (at: string) => liveAtHref(engine, server, at, current);

  return (
    <div className="metric-panels">
      <section className="metric-panel" aria-labelledby="blocking-episodes">
        <PanelHead
          id="blocking-episodes"
          name="Blocking"
          help={
            "The times one session held up others over the range. Veyra builds them from the " +
            "Live tab's reads every 30 seconds: the same head blocker in reads at most 75 " +
            "seconds apart is one episode. Each opens the Live tab at the moment it began, to " +
            "see who held what."
          }
        >
          <span>{rangeWords(range, "over")}</span>
        </PanelHead>
        <DataTable
          label="Blocking episodes"
          columns={advanced ? episodeDetailColumns : episodeColumns}
          rows={data.episodes}
          rowKey={(episode) => `${episode.start}-${episode.head}`}
          row={(episode) => ({ href: liveAt(episode.start), says: "Click to see the sessions at that moment" })}
          sort={null}
          empty={`Nothing waited for anything ${rangeWords(range, "over")}.`}
        />
      </section>

      <section id="blocking-deadlocks-part" className="metric-panel" aria-labelledby="blocking-deadlocks" tabIndex={-1}>
        <PanelHead
          id="blocking-deadlocks"
          name="Deadlocks"
          help={
            "Deadlocks recorded by SQL Server's built-in system_health session, read every " +
            "minute. Two sessions each waited for the other, so SQL Server ended one, the " +
            "victim, whose application got error 1205. The same pair again and again usually " +
            "needs an index or the same order of access in both. Each opens the Live tab at its moment."
          }
        >
          <span>from SQL Server&apos;s system_health session</span>
        </PanelHead>
        <DataTable
          label="Deadlocks"
          columns={deadlockColumns(advanced)}
          rows={data.deadlocks}
          rowKey={(deadlock) => deadlock.key}
          row={(deadlock) => ({ href: liveAt(deadlock.at), says: "Click to see the sessions at that moment" })}
          sort={null}
          empty={`No deadlock ${rangeWords(range, "over")}.`}
        />
      </section>
    </div>
  );
}

/**
 * The deadlocks' columns: when, what happened, and its sessions, the victim marked; the Advanced view adds each
 * session's login, database, lock, and statement, and the locked resources.
 *
 * @param advanced - Whether the Advanced view is on.
 * @returns The columns.
 */
function deadlockColumns(advanced: boolean): TableColumn<Deadlock>[] {
  const columns: TableColumn<Deadlock>[] = [
    { key: "at", title: "When", sortable: false, cell: (deadlock) => formatClockTime(deadlock.at) },
    { key: "summary", title: "What happened", sortable: false, main: true, cell: (deadlock) => deadlock.summary },
    {
      key: "sessions",
      title: "Sessions",
      sortable: false,
      priority: 2,
      cell: (deadlock) => (
        <ul className="deadlock-sessions">
          {deadlock.processes.map((process) => (
            <li key={process.id} className={process.victim ? "victim" : undefined}>
              <b>
                {programName(process.program)}
                {process.victim ? " · ended by SQL Server" : ""}
              </b>
              <small className="live-line faint">
                {process.host} · session {process.session}
                {advanced ? ` · ${process.login} · ${process.database} · waited for ${process.waits}` : ""}
              </small>
              <span className="live-line">{process.name}</span>
              {/* A deadlock keeps each statement's text, not its query hash, so it cannot open its page yet. */}
              {advanced && (
                <small className="live-text-plain">
                  <SensitiveText value={process.text} />
                </small>
              )}
            </li>
          ))}
        </ul>
      ),
    },
  ];

  if (!advanced) {
    return columns;
  }

  return [
    ...columns,
    {
      key: "resources",
      title: "Locked",
      sortable: false,
      priority: 3,
      cell: (deadlock) => (
        <ul className="deadlock-sessions">
          {deadlock.resources.map((resource, index) => (
            <li key={index}>
              <b>
                {resource.kind} {resource.target}
              </b>
              <small className="live-line faint">
                held by {resource.holders.join(", ") || "–"}; wanted by {resource.waiters.join(", ") || "–"}
              </small>
            </li>
          ))}
        </ul>
      ),
    },
  ];
}
