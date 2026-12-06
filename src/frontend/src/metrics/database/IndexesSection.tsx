import { useLocation } from "react-router";

import { api } from "../../api/client";
import type { IndexInfo } from "../../api/types";
import { DataTable, type TableColumn } from "../../ui/instruments";
import { unreadText } from "./unread";
import { formatAmount } from "../metricFormat";
import { useMetricData } from "../useMetricData";
import { databaseDetailId } from "./drill";
import { partHref } from "./HashTarget";
import { PanelHead } from "./helpNames";
import { shortCount } from "./liveFormat";
import { FindingItem } from "./StorageTab";
import { SystemHidden, useSystemShown } from "./SystemFilter";

/** Props for {@link IndexesSection}. */
export interface IndexesSectionProps {
  /** The engine. */
  engine: string;
  /** The server. */
  server: string;
  /** Whether the Advanced view is on. */
  advanced: boolean;
  /** Whether the login lacks a permission this tab needs, so an empty answer proves nothing (VEY-58). */
  blind?: boolean;
}

/** The indexes' columns, the index named with its database and table. */
const indexColumns: TableColumn<IndexInfo>[] = [
  {
    key: "index",
    title: "Index",
    cell: (index) => (
      <>
        {index.name || "(heap)"}{" "}
        <small className="faint">
          {index.database} · {index.table}
        </small>
      </>
    ),
  },
  {
    key: "keys",
    title: "Keys",
    cell: (index) => (
      <span className="mono">
        {index.keys}
        {index.include ? ` + ${index.include}` : ""}
      </span>
    ),
    priority: 2,
  },
  { key: "size", title: "Size", cell: (index) => formatAmount(index.sizeBytes), align: "end" },
  { key: "reads", title: "Reads", cell: (index) => shortCount(index.reads), align: "end" },
  { key: "writes", title: "Writes", cell: (index) => shortCount(index.writes), align: "end" },
  {
    key: "escalations",
    title: "Escalations",
    cell: (index) => shortCount(index.escalations),
    align: "end",
    priority: 3,
  },
];

/**
 * Index and statistics advice of a SQL Server (ADR 0020, area 9): missing, unused, and duplicate indexes, heaps, stale
 * statistics, and lock escalations, each with the statement to run; the Advanced view adds the largest indexes and
 * their use, each leading to its database's details on the same tab (ADR 0058: a database named anywhere opens it), since
 * Veyra keeps no page of a table.
 */
export function IndexesSection({ engine, server, advanced, blind = false }: IndexesSectionProps) {
  const location = useLocation();
  const [systemShown] = useSystemShown();
  // The server leaves the system databases out of the advice and the list unless System is on (VEY-66), and keeps the
  // Simple view to the five worst findings (VEY-67).
  const { data } = useMetricData(
    `indexes-${engine}-${server}`,
    (signal) => api.databaseIndexes(engine, server, systemShown, !advanced, signal),
    { choices: `${systemShown}-${advanced}` },
  );

  if (!data) {
    return null;
  }

  return (
    <section className="metric-panel" aria-labelledby="indexes-head">
      <PanelHead
        id="indexes-head"
        name="Indexes and statistics"
        help={
          "Advice read every hour from the missing index views, " +
          "sys.dm_db_index_usage_stats, and the statistics of tables over 100,000 rows: " +
          "indexes worth adding, unused or duplicate ones that only cost writes, heaps, " +
          "stale statistics, and lock escalations, each with the statement to run. Use " +
          "counts start when SQL Server starts, so judge them after it has run a while."
        }
      >
        <span>read every hour</span>
      </PanelHead>
      {data.findings.length === 0 ? (
        <p className="metrics-empty">
          {blind ? unreadText : "No index or statistics advice: nothing missing, unused, or stale stands out."}
        </p>
      ) : (
        <ul className="live-findings">
          {data.findings.map((finding, index) => (
            <FindingItem key={`${finding.kind}-${index}`} finding={finding} />
          ))}
        </ul>
      )}
      {advanced && data.indexes.length > 0 && (
        <DataTable
          label="Indexes"
          columns={indexColumns}
          rows={data.indexes}
          rowKey={(index) => `${index.database}-${index.table}-${index.name}`}
          row={(index) => ({
            href: partHref(location, databaseDetailId(index.database)),
            says: `Click to see ${index.database}'s files, log, and backups`,
          })}
          sort={null}
        />
      )}
      {advanced && <SystemHidden hidden={data.hiddenIndexes} noun="index" plural="indexes" />}
    </section>
  );
}
