import { useState } from "react";
import { Link } from "react-router";

import { api } from "../../api/client";
import type { MetricRange, QueryRow, QueryStoreState } from "../../api/types";
import { formatSeconds } from "../metricFormat";
import { rangeSearch, rangeWords } from "../metricRange";
import { useMetricData } from "../useMetricData";
import { PanelHead } from "./helpNames";
import { statementHref } from "./leads";
import { copyText, shortCount } from "./liveFormat";
import { queryOrderWords, querySortOf, statementSort } from "./querySort";
import { SystemHidden, SystemTag, useSystemShown } from "./SystemFilter";
import { TuningPanel } from "./TuningPanel";
import { SensitiveText } from "../../ui/HiddenValue";
import { BusyBox } from "../../ui/BusyBox";
import { DataTable, useSortParam, type TableColumn, type TableSort } from "../../ui/instruments";

/** Props for {@link QueriesTab}. */
export interface QueriesTabProps {
  /** The engine. */
  engine: string;
  /** The server. */
  server: string;
  /** The range. */
  range: MetricRange;
  /** Whether the Advanced view is on. */
  advanced: boolean;
}

/**
 * The Statements table's columns. The measures carry the queries read's sort names as their keys, so a heading asks
 * the server to rank by it before it keeps the top 100 (VEY-66); the server ranks highest first only.
 */
const statementColumns: TableColumn<QueryRow>[] = [
  {
    key: "statement",
    title: "Statement",
    sortable: false,
    main: true,
    cell: (row) => (
      <>
        {row.name}
        {row.system && <SystemTag />}
      </>
    ),
  },
  { key: "database", title: "Database", sortable: false, priority: 3, cell: (row) => row.database ?? "–" },
  { key: "totalTime", title: "Total", align: "end", cell: (row) => formatSeconds(row.totalSeconds) },
  { key: "runs", title: "Runs", align: "end", priority: 2, cell: (row) => shortCount(row.executions) },
  { key: "timePerRun", title: "Per run", align: "end", priority: 2, cell: (row) => formatSeconds(row.perRunSeconds) },
  { key: "cpu", title: "CPU", align: "end", priority: 3, cell: (row) => formatSeconds(row.cpuSeconds) },
  { key: "reads", title: "Reads", align: "end", priority: 3, cell: (row) => shortCount(row.reads) },
  {
    key: "findings",
    title: "Findings",
    sortable: false,
    priority: 2,
    cell: (row) =>
      row.findings.map((finding) => (
        <span key={finding.kind} className={`live-pill ${finding.severity === "warning" ? "bad" : "wait"}`}>
          {finding.kind}
        </span>
      )),
  },
  {
    key: "text",
    title: "Text",
    sortable: false,
    priority: 3,
    cell: (row) => (
      <small className="live-text-plain">
        <SensitiveText value={row.text} />
      </small>
    ),
  },
];

/**
 * A SQL Server's Queries tab (ADR 0020, area 4). The Simple view lists only the statements with something worth a
 * look, each named by what it does with its finding in words; the Advanced view ranks every statement by the heading
 * chosen, kept in the address, and the server ranks them (ADR 0058). A statement opens its page.
 */
export function QueriesTab({ engine, server, range, advanced }: QueriesTabProps) {
  const order = useSortParam("sort", statementSort("totalTime"));
  const [systemShown] = useSystemShown();
  // Both views rank by the order asked, so a figure that opens the statements that read the most finds them first in
  // Simple too; with none asked, the time they took.
  const sort = querySortOf(order.sort);
  const { data, error } = useMetricData(
    `queries-${engine}-${server}-${range}`,
    (signal) => api.databaseQueries(engine, server, range, systemShown, sort, !advanced, signal),
    { choices: `${systemShown}-${sort}-${advanced}` },
  );

  if (!data) {
    return error ? (
      <p className="metrics-error" role="alert">
        The queries could not be loaded: {error}
      </p>
    ) : (
      <BusyBox variant="inline" message="Reading the statements…" />
    );
  }

  const off = data.queryStoreOff;
  // The tab is given its range; a statement's page opens over the same one.
  const current = new URLSearchParams(rangeSearch(range));
  const link = (row: QueryRow) => statementHref(engine, server, row.queryHash, current);
  // The server ranks each measure highest first only, so every heading asks for that.
  const highestFirst = (next: TableSort): TableSort => ({ key: next.key, direction: "desc" });

  const store = off.length > 0 && <QueryStoreOff states={off} />;
  // The server leaves out its own statements, such as SSMS reading the catalog, unless asked (VEY-64, VEY-66).
  const statements = data.statements;
  const hidden = <SystemHidden hidden={data.hiddenStatements} noun="statement" />;

  if (!advanced) {
    // The server keeps the Simple view to the statements with a finding, read before its cut to 100 (VEY-67).
    const worth = statements;
    const busiest = data.busiest;

    return (
      <>
        {store}
        <TuningPanel engine={engine} server={server} range={range} advanced={false} />
        <section className="metric-panel" aria-labelledby="queries-findings">
          <PanelHead
            id="queries-findings"
            name="Queries worth a look"
            help={
              "The statements in which Veyra found a problem over the range: a plan that got " +
              "slower, a missing index, a parameter of the wrong type, a spill to tempdb. Read " +
              "every minute from sys.dm_exec_query_stats, and every 15 minutes from the busiest " +
              "statements' plans. Each leads to how to fix it. They are listed by the time they took, or by the " +
              "order a figure opened them with, as the most reads first."
            }
          >
            <span>
              {queryOrderWords(sort)} · {rangeWords(range, "over")}
            </span>
          </PanelHead>
          {worth.length === 0 ? (
            <p className="metrics-empty">
              No statement shows a problem {rangeWords(range, "over")}. The busiest was{" "}
              {busiest ? <Link to={link(busiest)}>{busiest.name}</Link> : "nothing"}.
            </p>
          ) : (
            <ul className="live-findings">
              {worth.map((row) => (
                <li key={row.queryHash} className={`live-finding ${row.findings[0]?.severity ?? "caution"}`}>
                  <i aria-hidden="true" />
                  <div>
                    <b>{row.findings[0]?.title}</b>
                    <p>
                      {row.name}
                      {row.database ? ` in ${row.database}` : ""}: {row.findings[0]?.detail}
                    </p>
                    <Link className="live-link" to={link(row)}>
                      How to fix it ›
                    </Link>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {hidden}
        </section>
      </>
    );
  }

  // Ranked by the server, so a statement outside the 100 slowest still shows when it reads or runs the most.
  const rows = statements;

  return (
    <>
      {store}
      <TuningPanel engine={engine} server={server} range={range} advanced />
      <section className="metric-panel" aria-labelledby="queries-ranking">
        <PanelHead
          id="queries-ranking"
          name="Statements"
          help={
            "Every statement that ran over the range, ranked by the heading chosen, the highest first, from " +
            "sys.dm_exec_query_stats, read every minute. Total is all runs together, Per run " +
            "the average, Reads the logical reads: 8 KB pages read from memory or disk. A " +
            "statement counts only while its plan stays in the cache."
          }
        >
          <span>{rangeWords(range, "over")}</span>
        </PanelHead>
        <DataTable
          label="Statements"
          columns={statementColumns}
          rows={rows}
          rowKey={(row) => row.queryHash}
          row={(row) => ({ href: link(row), says: "Click to open the statement" })}
          sort={statementSort(sort)}
          onSort={(next) => order.setSort(highestFirst(next))}
          sortHref={(next) => order.sortHref(highestFirst(next))}
          empty="No statement ran in this range, apart from Veyra's agent."
        />
        {hidden}
        {data.agentStatements > 0 && (
          <p className="database-agent-work">
            Not ranked: Veyra&apos;s agent, {data.agentStatements} statements, {formatSeconds(data.agentSeconds)} in
            all.
          </p>
        )}
      </section>
    </>
  );
}

/** The databases without Query Store, each with the statement that turns it on, for a DBA to run. */
function QueryStoreOff({ states }: { states: QueryStoreState[] }) {
  const [copied, setCopied] = useState<string | null>(null);

  return (
    <section className="metric-panel" aria-labelledby="queries-store">
      <PanelHead
        id="queries-store"
        name="Query Store is off"
        help={
          "Query Store keeps each statement's figures and plans inside its database, over " +
          "restarts; Veyra reads it every 15 minutes. These databases have it off, so a " +
          "statement's history ends once SQL Server drops its plan from the cache. A DBA " +
          "turns it on with the statement below."
        }
      >
        <span>
          {states.length === 1 ? "1 database" : `${states.length} databases`} keep no history of their statements
        </span>
      </PanelHead>
      <p className="metrics-empty">
        Without it, a statement&apos;s history ends when SQL Server forgets its plan. Veyra never changes a server; a
        DBA turns it on with one statement.
      </p>
      <ul className="live-plain">
        {states.map((state) => (
          <li key={state.database}>
            <b>{state.database}</b>
            {state.script && (
              <button
                type="button"
                className="button small"
                onClick={() =>
                  void copyText(state.script ?? "").then((done) => setCopied(done ? state.database : null))
                }
              >
                {copied === state.database ? "Copied" : "Copy the statement"}
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
