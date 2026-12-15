import { Link, useLocation, useSearchParams } from "react-router";

import type { DatabaseMetrics, DatabasePart, DatabaseTable, HiddenRows } from "../../api/types";
import { HelpTip } from "../../ui/HelpTip";
import { DataTable, RankedBars, TimeChart, type Lead, type RankedItem, type TableColumn } from "../../ui/instruments";
import { formatAmount, formatRate, formatShare } from "../metricFormat";
import { Ring } from "../Ring";
import { databaseRowId, showPart } from "./drill";
import { FigureTile } from "./FigureTile";
import { HashTarget, partHref } from "./HashTarget";
import { PanelHead } from "./helpNames";
import { areaHref } from "./leads";
import { connectionsRatio, connectionsTone, formatRows, wraparoundTone } from "./postgres";
import { seriesOf } from "./series";
import { SystemHidden, SystemTag } from "./SystemFilter";
import "./postgres.css";

/** Props for {@link PostgresOverview} and {@link PostgresDatabases}. */
export interface PostgresTabProps {
  /** The engine, as `db.system.name` spells it. */
  engine: string;
  /** The server. */
  server: string;
  /** The server's screen, from `GET /api/v1/metrics/databases/postgresql/{server}`. */
  database: DatabaseMetrics;
  /** Whether the Advanced view is on. */
  advanced: boolean;
}

/** The IDs of the Advanced view's charts, which the figures that sum them up scroll to. */
const connectionsPanel = "pg-connections-panel";
const transactionsPanel = "pg-transactions-panel";

/** A figure's lead to a chart on the screen: it scrolls there, gives it the focus, and pulses it (VEY-83). */
function toChart(id: string): Lead {
  return { onOpen: () => void showPart(id), says: "See them over the range" };
}

/**
 * A PostgreSQL server's Overview tab (VEY-33): its connections of the maximum and the database closest to transaction
 * ID wraparound as rings, then blocked sessions and deadlocks, the four figures that say whether it is healthy. The
 * Advanced view adds the longest running query and transactions now, and connections against the maximum and
 * transactions over the range (VEY-242). The wraparound ring leads to
 * the database's row on the Databases tab, and in the Advanced view the connections ring and the transaction figures
 * lead to their charts (ADR 0058). The server has no Live area, so the charts' moments lead nowhere.
 */
export function PostgresOverview({ engine, server, database, advanced }: PostgresTabProps) {
  const [params] = useSearchParams();
  const { card } = database;
  const ratio = connectionsRatio(card.connections, card.maxConnections);
  // The server picks the database oldest to wraparound (VEY-68).
  const oldest = database.overview.oldestWraparound;

  return (
    <>
      <section className="metric-panel pg-now" aria-labelledby="pg-now">
        <PanelHead
          id="pg-now"
          name="Now"
          help={
            "The server at its latest read, every 30 seconds: connections and transaction ID " +
            "age as rings, then blocked sessions, deadlocks, the longest query, and " +
            "transactions a second, each with its line over the range. Amber marks where an " +
            "alert would open."
          }
        >
          <span>{card.databases === 1 ? "1 database" : `${card.databases} databases`}</span>
        </PanelHead>
        <div className="pg-now-body">
          <div className="pg-rings">
            <div className="pg-ring">
              <Ring
                share={ratio}
                label="Connections"
                detail={`${whole(card.connections)} of ${whole(card.maxConnections)}`}
                tone={connectionsTone(ratio)}
              />
              <span className="pg-ring-help">
                <HelpTip label="Connections">
                  Sessions open on the server, idle ones too, against its max_connections, from pg_stat_database, read
                  every 30 seconds. Amber from 80% and red from 90%: at 100% new connections are refused. A connection
                  pool in front of the applications keeps it low.
                </HelpTip>
              </span>
              {advanced && (
                <button type="button" className="link-button pg-ring-go" onClick={() => showPart(connectionsPanel)}>
                  See them over the range ›
                </button>
              )}
            </div>
            <div className="pg-ring">
              <Ring
                share={card.wraparoundRatio}
                label="Wraparound"
                detail={oldest ? `oldest in ${oldest.name}` : "not reported"}
                tone={wraparoundTone(card.wraparoundRatio)}
              />
              <span className="pg-ring-help">
                <HelpTip label="Wraparound">
                  How close the database nearest the limit is to transaction ID wraparound: age(datfrozenxid) against
                  about 2.1 billion, read every 30 seconds. Vacuum freezes old rows and lowers it. Amber from 50% and
                  red from 75%; near the limit PostgreSQL stops taking writes, so make sure autovacuum keeps up.
                </HelpTip>
              </span>
              {oldest && (
                <Link
                  className="link-button pg-ring-go"
                  to={areaHref(engine, server, "databases", params, { hash: databaseRowId(oldest.name) })}
                  aria-label={`See ${oldest.name} and the other databases`}
                >
                  See the databases ›
                </Link>
              )}
            </div>
          </div>
          <div className="database-tiles pg-tiles">
            <FigureTile
              label="Blocked"
              help={
                "Sessions that have waited over 30 seconds for a lock, from pg_locks, read every " +
                "30 seconds. 0 is normal. The usual cause is a session that holds a lock in a " +
                "long or idle transaction."
              }
              value={whole(card.blocked)}
              unit="sessions"
              line={database.blocked}
              warn={card.blocked !== null && card.blocked > 0}
              lead={null}
            />
            <FigureTile
              label="Deadlocks"
              help={
                "Deadlocks in the last 15 minutes, from pg_stat_database. PostgreSQL ends one of " +
                "the two transactions with an error. Deadlocks that repeat usually mean two parts " +
                "of an application lock the same rows in a different order."
              }
              value={whole(card.deadlocks)}
              unit="in 15 min"
              line={database.deadlocks}
              warn={card.deadlocks !== null && card.deadlocks > 0}
              lead={null}
            />
            {/* The server's workload and its longest query say less about its health; Simple keeps to four figures. */}
            <div className="advanced-only pg-tiles-more">
              <FigureTile
                label="Longest query"
                help={
                  "The longest active query of the applications now, from pg_stat_activity, read " +
                  "every 30 seconds; autovacuum and the agent's own session are left out. Amber " +
                  "from 5 minutes."
                }
                value={card.longestQuerySeconds === null ? "–" : formatClock(card.longestQuerySeconds)}
                unit={card.longestQuerySeconds !== null && card.longestQuerySeconds >= 60 ? "min" : "s"}
                line={database.longestQuery}
                warn={card.longestQuerySeconds !== null && card.longestQuerySeconds >= 300}
                lead={null}
              />
              <FigureTile
                label="Commits"
                help={
                  "Transactions committed a second, from pg_stat_database, read every 30 seconds. " +
                  "It is the server's workload; read it against its usual."
                }
                value={formatRate(card.commitsPerSecond)}
                unit="/s"
                line={database.commits ?? database.requests}
                lead={advanced ? toChart(transactionsPanel) : null}
              />
              <FigureTile
                label="Rollbacks"
                help={
                  "Transactions rolled back a second, from pg_stat_database, read every 30 seconds. " +
                  "A few are normal. A rise means the applications run into errors, such as " +
                  "deadlocks, timeouts, or broken constraints."
                }
                value={formatRate(card.rollbacksPerSecond)}
                unit="/s"
                line={database.rollbacks ?? database.requests}
                lead={advanced ? toChart(transactionsPanel) : null}
              />
            </div>
          </div>
        </div>
      </section>
      {advanced && (
        <div className="metric-panels">
          <section
            id={connectionsPanel}
            className="metric-panel db-drill-target"
            aria-labelledby="pg-connections"
            tabIndex={-1}
          >
            <PanelHead
              id="pg-connections"
              name="Connections"
              help={
                "Sessions open over the range, idle ones too, against max_connections, the dashed " +
                "line, read every 30 seconds. A line that keeps climbing toward the maximum means " +
                "connections leak or a pool is set too large."
              }
            >
              <span>in use against the maximum</span>
            </PanelHead>
            <TimeChart
              title="Connections"
              format={whole}
              tallest={320}
              series={[
                seriesOf(database.connections, "var(--accent)", { name: "In use", filled: true }),
                ...(database.maxConnections
                  ? [seriesOf(database.maxConnections, "var(--faint)", { name: "Maximum", dashed: true })]
                  : []),
              ]}
            />
          </section>
          <section
            id={transactionsPanel}
            className="metric-panel db-drill-target"
            aria-labelledby="pg-transactions"
            tabIndex={-1}
          >
            <PanelHead
              id="pg-transactions"
              name="Transactions"
              help={
                "Transactions committed and rolled back a second over the range, from " +
                "pg_stat_database, read every 30 seconds. Rollbacks that rise while commits stay " +
                "level mean more of the applications' work fails."
              }
            >
              <span>committed and rolled back per second</span>
            </PanelHead>
            <TimeChart
              title="Transactions"
              format={(value) => formatRate(value)}
              tallest={320}
              series={[
                seriesOf(database.commits ?? database.requests, "var(--ok-fg)", { name: "Commits", filled: true }),
                ...(database.rollbacks ? [seriesOf(database.rollbacks, "var(--error-fg)", { name: "Rollbacks" })] : []),
              ]}
            />
          </section>
        </div>
      )}
    </>
  );
}

/** The share of a table's rows that are dead from which vacuums fall behind: amber from a fifth, red from half. */
const deadAmber = 0.2;
const deadRed = 0.5;

/** A table's full name, with its schema. */
function tableName(table: DatabaseTable): string {
  return table.schema ? `${table.schema}.${table.name}` : table.name;
}

/** A ranked bar's tone from a rule's tone. */
function barTone(tone: "ok" | "warn" | "bad"): RankedItem["tone"] {
  return tone === "bad" ? "critical" : tone === "warn" ? "warning" : "accent";
}

/** The tone of a share of dead rows, at the levels where vacuums fall behind. */
function deadTone(ratio: number | null): "ok" | "warn" | "bad" {
  if (ratio === null || ratio < deadAmber) {
    return "ok";
  }

  return ratio < deadRed ? "warn" : "bad";
}

/**
 * A PostgreSQL server's Databases tab (VEY-33). Simple says in a line how many databases there are and names those that
 * need a look (VEY-242); the server read has no way to list only those, so the lists are Advanced. Advanced shows each
 * database with its size and growth, how far its oldest transaction ID is to wraparound, and its dead rows; then the
 * tables with the most dead rows, which a vacuum clears, as ranked bars. It adds connections per database, manual
 * vacuums, each database's transaction ID age as bars, and every dead-row figure of the tables. A database named
 * anywhere on the tab leads to its row, which an address naming it scrolls to and pulses (ADR 0058, "Drilling in").
 */
export function PostgresDatabases({ database, advanced }: PostgresTabProps) {
  const location = useLocation();
  // The server leaves out postgres and the templates unless System is on (VEY-64, VEY-66); the Overview's
  // wraparound still counts them.
  const listed = database.databases;
  const toDatabase = (name: string): Lead => ({
    href: partHref(location, databaseRowId(name)),
    says: `Click to see ${name} in the list`,
  });

  const columns: TableColumn<DatabasePart>[] = [
    {
      key: "name",
      title: "Name",
      cell: (part) => (
        <HashTarget id={databaseRowId(part.name)}>
          {part.name}
          {part.system && <SystemTag />}
        </HashTarget>
      ),
    },
    { key: "size", title: "Size", cell: (part) => formatAmount(part.sizeBytes), align: "end" },
    {
      key: "growth",
      title: "Growth / day",
      cell: (part) =>
        part.growthBytesPerDay === null
          ? "–"
          : `${sign(part.growthBytesPerDay)}${formatAmount(Math.abs(part.growthBytesPerDay))}`,
      align: "end",
      priority: 2,
    },
    ...(advanced
      ? [
          {
            key: "connections",
            title: "Connections",
            cell: (part: DatabasePart) => whole(part.connections),
            align: "end" as const,
            priority: 3 as const,
          },
        ]
      : []),
    {
      key: "age",
      title: "Transaction ID age",
      cell: (part) => (
        <span className={`pg-tone ${wraparoundTone(part.wraparoundRatio)}`}>{formatShare(part.wraparoundRatio)}</span>
      ),
      align: "end",
    },
    {
      key: "dead",
      title: "Dead rows",
      cell: (part) => (
        <>
          {formatShare(part.deadRowsRatio)}
          {part.deadRows !== null && <small className="pg-muted"> {formatRows(part.deadRows)}</small>}
        </>
      ),
      align: "end",
    },
    ...(advanced
      ? [
          {
            key: "vacuums",
            title: "Manual vacuums / day",
            cell: (part: DatabasePart) => whole(part.vacuums),
            align: "end" as const,
            priority: 3 as const,
          },
        ]
      : []),
  ];

  return (
    <div className="metric-panels pg-panels">
      {!advanced && <NeedALook databases={listed} />}
      <section className="metric-panel advanced-only" aria-labelledby="pg-databases">
        <PanelHead
          id="pg-databases"
          name="Databases"
          help={
            "Each database with its size and growth a day, its transaction ID age against the " +
            "wraparound limit, and its share of dead rows, read every 30 seconds. The age turns " +
            "amber from 50% and red from 75%. Advanced adds its sessions and manual " +
            "vacuums a day; autovacuum runs are not counted."
          }
        >
          <span>{listed.length === 1 ? "1 database" : `${listed.length} databases`}</span>
        </PanelHead>
        {listed.length === 0 ? (
          <p className="metrics-empty">The server reports no databases.</p>
        ) : (
          // A database's row is where everything that names it leads, so the row itself leads nowhere further.
          <DataTable
            label="Databases"
            columns={columns}
            rows={listed}
            rowKey={(part) => part.name}
            row={() => null}
            sort={null}
          />
        )}
        <SystemHidden hidden={database.hiddenDatabases} noun="database" />
      </section>
      {advanced && <Wraparound databases={listed} toDatabase={toDatabase} />}
      <Tables tables={database.tables} hidden={database.hiddenTables} advanced={advanced} toDatabase={toDatabase} />
    </div>
  );
}

/**
 * Simple's line on the databases: how many there are, and which need a look because their transaction ID age or their
 * dead rows are past amber. It counts the rows the server sent and hides none.
 */
function NeedALook({ databases }: { databases: DatabasePart[] }) {
  const count = databases.length === 1 ? "1 database" : `${databases.length} databases`;
  const needy = databases
    .filter((part) => wraparoundTone(part.wraparoundRatio) !== "ok" || deadTone(part.deadRowsRatio) !== "ok")
    .map((part) => part.name);
  const verb = needy.length === 1 ? "needs" : "need";
  const says =
    needy.length === 0
      ? `${count}, none near wraparound or behind on vacuums.`
      : `${count}; ${listWords(needy)} ${verb} a look: transaction ID age or dead rows are past amber.`;

  return (
    <p className="metric-more pg-need-a-look">
      {says} Advanced lists each database, its size, growth, and transaction ID age, and the tables with the most dead
      rows.
    </p>
  );
}

/** Names as words: `shop`, `shop and reporting`, `shop, reporting, and sales`. */
function listWords(names: string[]): string {
  return names.length <= 2 ? names.join(" and ") : `${names.slice(0, -1).join(", ")}, and ${names.at(-1)}`;
}

/** Props for {@link Wraparound}. */
interface WraparoundProps {
  /** The databases, in the server's order. */
  databases: DatabasePart[];
  /** Where a database leads: its row in the list. */
  toDatabase: (name: string) => Lead;
}

/**
 * How far each database's oldest transaction ID is to wraparound, as bars of the limit coloured at the wraparound
 * rule's levels, in the server's order. Advanced only: the list above says the same in figures.
 */
function Wraparound({ databases, toDatabase }: WraparoundProps) {
  const items: RankedItem[] = databases.flatMap((part) =>
    part.wraparoundRatio === null
      ? []
      : [
          {
            key: part.name,
            label: part.name,
            detail:
              part.transactionIdAge === null ? undefined : `${formatRows(part.transactionIdAge)} of 2.1B transactions`,
            value: part.wraparoundRatio,
            tone: barTone(wraparoundTone(part.wraparoundRatio)),
          },
        ],
  );

  if (items.length === 0) {
    return null;
  }

  return (
    <section className="metric-panel" aria-labelledby="pg-wraparound">
      <PanelHead
        id="pg-wraparound"
        name="Transaction ID age"
        help={
          "Each database's age(datfrozenxid) against the wraparound limit of about 2.1 billion " +
          "transactions, read every 30 seconds. Amber from 50% and red from 75%; near the limit " +
          "PostgreSQL stops taking writes. Vacuum freezes old rows and lowers it."
        }
      >
        <span>of the wraparound limit, per database</span>
      </PanelHead>
      <RankedBars
        title="Transaction ID age"
        items={items}
        format={(value) => formatShare(value)}
        max={1}
        shares={false}
        bar={(item) => toDatabase(item.key)}
      />
    </section>
  );
}

/** Props for {@link Tables}. */
interface TablesProps {
  /** The tables with the most dead rows, the most first; the catalog's only when System is on. */
  tables: DatabaseTable[];
  /** The catalog's tables the server left out. */
  hidden: HiddenRows;
  /** Whether the Advanced view is on. */
  advanced: boolean;
  /** Where a database leads: its row in the list. */
  toDatabase: (name: string) => Lead;
}

/**
 * The tables with the most dead rows, as bars in the server's order, each with the share of its rows that are dead
 * and its manual vacuums of the day, leading to its database. The Advanced view adds every figure in a table.
 */
function Tables({ tables, hidden, advanced, toDatabase }: TablesProps) {
  const keyOf = (table: DatabaseTable) => `${table.database}.${table.schema ?? ""}.${table.name}`;
  const items: RankedItem[] = tables.map((table) => ({
    key: keyOf(table),
    label: tableName(table),
    detail: `in ${table.database} · ${formatShare(table.deadRowsRatio)} dead · ${whole(table.vacuums)} manual vacuums a day`,
    value: table.deadRows ?? 0,
    tone: barTone(deadTone(table.deadRowsRatio)),
  }));
  const databaseOf = new Map(tables.map((table) => [keyOf(table), table.database]));
  const columns: TableColumn<DatabaseTable>[] = [
    {
      key: "table",
      title: "Table",
      cell: (table) => (
        <>
          <code>{tableName(table)}</code>
          <small className="pg-muted"> in {table.database}</small>
        </>
      ),
    },
    { key: "live", title: "Live rows", cell: (table) => formatRows(table.liveRows), align: "end", priority: 2 },
    { key: "dead", title: "Dead rows", cell: (table) => formatRows(table.deadRows), align: "end" },
    {
      key: "share",
      title: "Dead share",
      cell: (table) => (
        <span className={`pg-tone ${deadTone(table.deadRowsRatio)}`}>{formatShare(table.deadRowsRatio)}</span>
      ),
      align: "end",
    },
    {
      key: "vacuums",
      title: "Manual vacuums / day",
      cell: (table) => whole(table.vacuums),
      align: "end",
      priority: 3,
    },
  ];

  return (
    <section className="metric-panel advanced-only" aria-labelledby="pg-tables">
      <PanelHead
        id="pg-tables"
        name="Dead rows"
        help={
          "The tables with the most dead rows: old versions of rows left by updates and " +
          "deletes, which take space and slow scans until a vacuum clears them. Read every " +
          "30 seconds. Amber from a fifth dead and red from half: autovacuum falls behind " +
          "on that table."
        }
      >
        <span>the tables with the most, until a vacuum clears them</span>
      </PanelHead>
      {tables.length === 0 ? (
        <p className="metrics-empty">No table has dead rows.</p>
      ) : (
        <RankedBars
          title="Dead rows"
          items={items}
          format={formatRows}
          bar={(item) => toDatabase(databaseOf.get(item.key) ?? "")}
        />
      )}
      {advanced && tables.length > 0 && (
        <DataTable
          label="Tables with dead rows"
          columns={columns}
          rows={tables}
          rowKey={keyOf}
          row={(table) => toDatabase(table.database)}
          sort={null}
        />
      )}
      <SystemHidden hidden={hidden} noun="table" />
    </section>
  );
}

/** A whole number with thousands separators, or a dash. */
function whole(value: number | null): string {
  return value === null ? "–" : Math.round(value).toLocaleString("en-US");
}

/** The sign of a growth: `+` when it grew, `−` when it shrank. */
function sign(value: number): string {
  return value < 0 ? "−" : "+";
}

/** Seconds as a clock, `6:52` for nearly seven minutes, `1:02:14` from an hour; under a minute, the seconds alone. */
function formatClock(seconds: number): string {
  const total = Math.round(seconds);

  if (total < 60) {
    return String(total);
  }

  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const rest = String(total % 60).padStart(2, "0");

  return hours > 0 ? `${hours}:${String(minutes).padStart(2, "0")}:${rest}` : `${minutes}:${rest}`;
}
