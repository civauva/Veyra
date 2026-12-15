import { Link, useSearchParams } from "react-router";

import type { WaitedStatement, WaitsByHour } from "../../api/client";
import type { MetricRange } from "../../api/types";
import { HelpTip } from "../../ui/HelpTip";
import {
  DataTable,
  HeatMap,
  Instrument,
  InstrumentPair,
  PickChip,
  cellPick,
  formatMs,
  useSortParam,
  usePick,
  useSteps,
  type CellPick,
  type HeatCell,
  type TableColumn,
} from "../../ui/instruments";
import { clockOf, momentOf } from "../../ui/instruments/format";
import { formatSpan } from "../metricFormat";
import { isPreset, rangeWords } from "../metricRange";
import { areaHref, statementHref } from "./leads";
import { useSystemShown } from "./SystemFilter";
import { useWaitedStatements, useWaitShares, useWaitsByHour } from "./useWaits";
import {
  categoryLead,
  categoryShares,
  categoryWords,
  mostWaited,
  pickTypes,
  waitSort,
  waitTableSort,
  waitSteps,
  waitsGroupKey,
  waitsPickKey,
  waitsSentence,
  waitsSortKey,
  type CategoryShare,
} from "./waitsWords";
import "./waits.css";

/** Props for {@link WaitsArea}. */
export interface WaitsAreaProps {
  /** The engine, as `db.system.name` spells it. */
  engine: string;
  /** The server. */
  server: string;
  /** The shared range. */
  range: MetricRange;
  /** Whether the Advanced view is on: it adds the heat map and the statements, read only then. */
  advanced: boolean;
  /**
   * The area of the server that holds its backups, where a backup that waited leads: `backups` in Console, and the
   * Databases area (`storage`) when left out, as in Forecast.
   */
  backupsArea?: string;
}

/**
 * A SQL Server's Waits area (ADR 0058, sketch a4 of VEY-181; ADR 0020 area 3). Simple says in words what the server
 * waited for most against its usual and how to fix it, with four figures and the three largest kinds of waiting.
 * Advanced adds the same waits by SQL Server's own names in a heat map, step by step; picking cells keeps the pick in
 * the address as a chip, never changing the range, and ranks on the server the statements that waited in them, with
 * their blocker, plans, and advice, each leading to its statement's page.
 */
export function WaitsArea({ engine, server, range, advanced, backupsArea = "storage" }: WaitsAreaProps) {
  const { now, before } = useWaitShares(engine, server, range);
  const shares = now.data ? categoryShares(now.data.rows, before.data?.rows ?? null) : [];
  const during = isPreset(range) ? `Over ${rangeWords(range)}` : capitalize(rangeWords(range));
  const [params] = useSearchParams();
  const leads = { engine, server, params };

  return (
    <div className="wt">
      <section data-panel className="wt-card" aria-labelledby="wt-title">
        <header className="wt-head">
          <h2 id="wt-title">Waits</h2>
          <HelpTip label="Waits">
            What sessions waited for over the range, from SQL Server&apos;s own wait totals (sys.dm_os_wait_stats), read
            every 15 seconds, idle waits left out. The usual is the same length of time just before. Locks mean
            blocking, disk means reads from disk, CPU a busy processor.
          </HelpTip>
        </header>
        {now.error && !now.data && (
          <p className="metrics-error" role="alert">
            The waits could not be loaded: {now.error}
          </p>
        )}
        {now.notFound && (
          <p className="metrics-empty" data-panel-empty>
            {server} sent no waits {rangeWords(range, "within")}.
          </p>
        )}
        {now.data && (
          <>
            <p className="wt-sentence">{waitsSentence(server, during, shares)}</p>
            <Figures shares={shares} {...leads} />
            <ShortList shares={shares} {...leads} />
          </>
        )}
      </section>
      {advanced && <AdvancedWaits engine={engine} server={server} range={range} backupsArea={backupsArea} />}
    </div>
  );
}

/** Props for {@link Figures} and {@link ShortList}: the shares and where each leads. */
interface SharesProps {
  /** The categories, the most waited first. */
  shares: CategoryShare[];
  /** The engine. */
  engine: string;
  /** The server. */
  server: string;
  /** The address's query parameters, whose range the leads keep. */
  params: URLSearchParams;
}

/**
 * The three largest kinds of waiting as shares, and all waiting together, each against its usual. Each leads where its
 * cause is (ADR 0058), and its question mark says what it means.
 */
function Figures({ shares, engine, server, params }: SharesProps) {
  const total = shares.reduce((sum, one) => sum + one.seconds, 0);
  const usual = shares.every((one) => one.usualSeconds === null)
    ? null
    : shares.reduce((sum, one) => sum + (one.usualSeconds ?? 0), 0);

  return (
    <ul className="wt-figures" aria-label="Figures">
      {shares.slice(0, 3).map((one) => {
        const above = one.usualShare !== null && one.share >= one.usualShare * 1.5 && one.share >= 0.1;
        const words = categoryWords(one.category);
        const lead = categoryLead(one.category);

        return (
          <Figure
            key={one.category}
            label={`Waiting for ${words.noun}`}
            value={`${Math.round(one.share * 100)}%`}
            detail={`of all waiting${one.usualShare !== null ? ` · usual ${Math.round(one.usualShare * 100)}%` : ""}`}
            help={`${words.words}: their share of all the time sessions waited in the range, against the same length of time just before. ${words.fix}`}
            href={areaHref(engine, server, lead.area, params, { query: lead.query })}
            says={lead.says}
            warn={above}
          />
        );
      })}
      <Figure
        label="Waited in all"
        value={formatSpan(total)}
        detail={usual === null ? "all sessions together" : `usual ${formatSpan(usual)}`}
        help="How long all sessions waited together in the range, idle waits left out, against the same length of time just before. The statements that took the most time are on Queries."
        href={areaHref(engine, server, "queries", params)}
        says="See the statements that took the most time"
      />
    </ul>
  );
}

/** Props for {@link Figure}. */
interface FigureProps {
  /** What the figure is. */
  label: string;
  /** The figure, formatted. */
  value: string;
  /** What it is compared with, under it. */
  detail: string;
  /** What it means, behind its question mark. */
  help: string;
  /** Where it leads. */
  href: string;
  /** Where it leads, in a few words. */
  says: string;
  /** Whether it is clearly above its usual, drawn amber. */
  warn?: boolean;
}

/**
 * One figure of the Waits card. Its link lies over the whole tile, under its name's row, since a link cannot hold the
 * question mark's button.
 */
function Figure({ label, value, detail, help, href, says, warn = false }: FigureProps) {
  return (
    <li className={warn ? "wt-figure warn" : "wt-figure"} data-figure>
      <span className="wt-figure-name">
        <small>{label}</small>
        <HelpTip label={label}>{help}</HelpTip>
      </span>
      <b>{value}</b>
      <span>{detail}</span>
      <span className="wt-figure-where" aria-hidden="true">
        {says} ›
      </span>
      <Link className="wt-figure-open" to={href} aria-label={`${label}: ${value}, ${detail}. ${says}`} />
    </li>
  );
}

/** The three largest kinds of waiting in words, with their time and their usual, each leading where its cause is. */
function ShortList({ shares, engine, server, params }: SharesProps) {
  if (shares.length === 0) {
    return null;
  }

  return (
    <ul className="wt-list" aria-label="What it waited for">
      {shares.slice(0, 3).map((one) => {
        const words = categoryWords(one.category);
        const lead = categoryLead(one.category);

        return (
          <li key={one.category}>
            <span className="wt-list-name">
              <Link
                to={areaHref(engine, server, lead.area, params, { query: lead.query })}
                aria-label={`${words.words}: ${formatSpan(one.seconds)}. ${lead.says}`}
              >
                {words.words}
              </Link>
              <HelpTip label={one.category}>
                {words.fix} {lead.says}.
              </HelpTip>
            </span>
            <b>{formatSpan(one.seconds)}</b>
            <small>{one.usualSeconds === null ? "" : `usual ${formatSpan(one.usualSeconds)}`}</small>
          </li>
        );
      })}
    </ul>
  );
}

/** Props for {@link AdvancedWaits}. */
interface AdvancedWaitsProps {
  /** The engine. */
  engine: string;
  /** The server. */
  server: string;
  /** The shared range. */
  range: MetricRange;
  /** The area that holds the server's backups. */
  backupsArea: string;
}

/** The heat map of waits by SQL Server's own names and the statements that waited in the cells picked. */
function AdvancedWaits({ engine, server, range, backupsArea }: AdvancedWaitsProps) {
  const [params, setParams] = useSearchParams();
  const { ref, steps, width, measured } = useSteps<HTMLDivElement>();
  const [system] = useSystemShown();
  const group = params.get(waitsGroupKey) === "category" ? "category" : "type";
  const { sort, setSort, sortHref } = useSortParam(waitsSortKey, mostWaited);
  const shown = waitTableSort(sort);
  // The map reads once its width is measured, at the steps it has room for, rather than once at a guess and again.
  const map = useWaitsByHour(engine, server, range, {
    steps: waitSteps(range, steps),
    group,
    system,
    waiting: !measured,
  });
  const data = map.data;
  // A pick the map's window no longer holds, as after a narrower range, is not shown and leaves the address; any
  // overlap keeps it, as the map's first aligned cell may start before the range does.
  const { pick, setPick, clear, asRange } = usePick(cellPick, waitsPickKey, { within: data });
  const mapDone = data !== null || map.notFound || map.error !== null;
  // A pick is read once the map has answered: it may lie outside the range, and a picked category names its wait
  // types only then. Until then nothing is read; a map that failed leaves a picked type its own name.
  const types = pick && !mapDone ? null : pick ? pickTypes(pick.rows, data?.rows ?? null, group) : [];
  const unnamed = pick !== null && types === null && mapDone;
  const statements = useWaitedStatements(engine, server, range, pick, types, waitSort(sort));
  const narrow = width < 640;

  /** Shows the waits by type or by category; the pick names rows of the other grouping, so it goes. */
  function groupBy(next: "type" | "category") {
    setParams((current) => {
      const kept = new URLSearchParams(current);

      if (next === "category") {
        kept.set(waitsGroupKey, "category");
      } else {
        kept.delete(waitsGroupKey);
      }

      kept.delete(waitsPickKey);

      return kept;
    });
  }

  const columns: TableColumn<WaitedStatement>[] = [
    {
      key: "statement",
      title: "Statement",
      sortable: false,
      main: true,
      cell: (row) => (
        <span className="wt-statement">
          <b>{row.name}</b>
          <code>{row.text}</code>
          {row.command && (
            // SQL Server gives such work no query hash, so it has no statement page, runs, or advice (VEY-244).
            <small className="wt-command">
              SQL Server's own command{row.program ? ` · run by ${row.program}` : ""}
            </small>
          )}
        </span>
      ),
    },
    { key: "waited", title: "Waited", align: "end", cell: (row) => formatSpan(row.waitedSeconds) },
    { key: "runs", title: "Runs", align: "end", priority: 2, cell: (row) => count(row.runs) },
    {
      key: "average",
      title: "Avg wait",
      align: "end",
      priority: 2,
      cell: (row) => (row.averageWaitMs === null ? "–" : formatMs(row.averageWaitMs)),
    },
    { key: "longest", title: "Longest", align: "end", priority: 3, cell: (row) => formatMs(row.longestWaitMs) },
    { key: "sessions", title: "Sessions", align: "end", priority: 3, cell: (row) => count(row.sessions) },
    {
      key: "blocker",
      title: "Blocked by",
      sortable: false,
      priority: 2,
      cell: (row) => <Blocker engine={engine} server={server} statement={row} params={params} />,
    },
    {
      key: "plans",
      title: "Plans",
      align: "end",
      priority: 3,
      cell: (row) => <Plans engine={engine} server={server} statement={row} params={params} />,
    },
    { key: "advice", title: "Advice", sortable: false, priority: 2, cell: (row) => <AdviceBadge statement={row} /> },
  ];

  return (
    <div className="wt-advanced advanced-only">
      <p className="wt-divider">
        <span>Advanced</span> The same waits, by SQL Server&apos;s own names, step by step.
      </p>
      <InstrumentPair columns="3fr 2fr">
        <Instrument
          title="Waits by hour"
          note={data ? `heat map · seconds waited in each ${formatSpan(data.bucketSeconds)}` : "heat map"}
          help={
            "Each row is a wait type by SQL Server's own name, or a category of them; each cell is the time sessions " +
            "waited in one step. Darker is more. Click a cell, or drag across cells, to rank below the statements " +
            "that waited in them; the pick stays in the address and never changes the range."
          }
          tools={
            <>
              {pick && <PickChip label={pickWords(pick, data)} onClear={clear} onUseAsRange={asRange} />}
              <span className="wt-toggle" role="group" aria-label="Rows">
                <button type="button" aria-pressed={group === "type"} onClick={() => groupBy("type")}>
                  Types
                </button>
                <button type="button" aria-pressed={group === "category"} onClick={() => groupBy("category")}>
                  Categories
                </button>
              </span>
            </>
          }
        >
          <div ref={ref} className="wt-map">
            {map.notFound && <p className="metrics-empty">No waits {rangeWords(range, "within")}.</p>}
            {map.error && !data && (
              <p className="metrics-error" role="alert">
                The waits could not be loaded: {map.error}
              </p>
            )}
            {data && (
              <HeatMap
                title="Waits by hour"
                columns={columnsOf(data)}
                rows={data.rows.map((row) =>
                  // A narrow map names a type by SQL Server's name alone; its category is in the readout.
                  group === "type" && narrow
                    ? { key: row.key, label: row.key }
                    : { key: row.key, label: row.category, code: group === "type" ? row.key : undefined },
                )}
                counts={data.rows.map((row) => row.cells)}
                format={(seconds) => `${formatSpan(seconds)} waited`}
                describe={(cell) => describeCell(cell, data)}
                cell={(cell) => ({
                  onOpen: () => setPick({ from: cell.column.from, to: cell.column.to, rows: [cell.row.key] }),
                  says: "Click to list the statements that waited",
                })}
                pick={pick}
                onPick={setPick}
                labelWidth={group === "type" && !narrow ? 230 : 130}
                // A few rows stay thin rather than stretch to a third of the window.
                tallest={Math.min(520, data.rows.length * 36 + 40)}
              />
            )}
          </div>
        </Instrument>
        <Instrument
          title={pick ? "Statements that waited in the pick" : "Statements that waited"}
          note={`${pick ? "in the picked cells" : rangeWords(range, "in")} · ranked by the server`}
          help={
            "The statements the live view saw waiting, read every 30 seconds, so each read counts as up to 30 seconds " +
            "waited. Each opens its statement's page with its plans, history, and advice; the blocker opens the " +
            "statement that held it up."
          }
        >
          {unnamed && (
            <p className="metrics-empty">
              The pick names no wait type the heat map shows {rangeWords(range, "within")}. Clear it, or pick again.
            </p>
          )}
          {statements.error && !statements.data && (
            <p className="metrics-error" role="alert">
              The statements could not be loaded: {statements.error}
            </p>
          )}
          {statements.data && !unnamed && (
            <DataTable
              label="Statements that waited"
              columns={columns}
              rows={statements.data.statements}
              rowKey={(row) => `${row.queryHash || row.command}-${row.database}`}
              row={(row) => {
                const lead = commandLead(row, engine, server, backupsArea, params);

                return lead !== undefined
                  ? lead
                  : { href: statementHref(engine, server, row.queryHash, params), says: "Click to open the statement" };
              }}
              sort={shown}
              onSort={setSort}
              sortHref={sortHref}
              empty={
                <p className="metrics-empty">
                  The live view saw no statement waiting {pick ? "in the picked cells" : rangeWords(range, "within")}.
                  The heat map counts every wait, while the live view reads the sessions every 30 seconds: waits of SQL
                  Server's own work, or of work shorter than one read, are on the map but not here.
                </p>
              }
            />
          )}
        </Instrument>
      </InstrumentPair>
    </div>
  );
}

/** Props for {@link Blocker} and {@link Plans}. */
interface CellProps {
  /** The engine. */
  engine: string;
  /** The server. */
  server: string;
  /** The statement of the row. */
  statement: WaitedStatement;
  /** The address's query parameters, whose range the links keep. */
  params: URLSearchParams;
}

/** The session that blocked the statement most often, leading to the statement it ran. */
function Blocker({ engine, server, statement, params }: CellProps) {
  const blocker = statement.blockedBy;

  if (!blocker) {
    return <span className="wt-muted">–</span>;
  }

  const who = `${blocker.program || blocker.host || "a session"} · session ${blocker.sessionId}`;

  if (!blocker.queryHash) {
    return <span>{who}</span>;
  }

  return (
    <Link
      data-control=""
      to={statementHref(engine, server, blocker.queryHash, params)}
      title={blocker.name || undefined}
      aria-label={`Blocked by ${who}${blocker.name ? `, ${blocker.name}` : ""}: open its statement`}
    >
      {who}
    </Link>
  );
}

/** The statement's plans, each opening the statement's page on that plan; red when it has more than one. */
function Plans({ engine, server, statement, params }: CellProps) {
  if (statement.plans.length === 0) {
    return <span className="wt-muted">–</span>;
  }

  return (
    <span className={statement.plans.length > 1 ? "wt-plans many" : "wt-plans"}>
      {statement.plans.map((plan, index) => (
        <Link
          key={plan}
          data-control=""
          to={statementHref(engine, server, statement.queryHash, params, plan)}
          aria-label={`Plan ${index + 1} of ${statement.name}`}
        >
          {index + 1}
        </Link>
      ))}
    </span>
  );
}

/** The tuning advisor's first advice, or what the plans show, as a badge. */
function AdviceBadge({ statement }: { statement: WaitedStatement }) {
  const advice = statement.advice[0];
  const finding = statement.findings[0];
  const title = advice?.title ?? finding?.title;

  if (!title) {
    return null;
  }

  const severity = advice?.severity ?? finding?.severity ?? "caution";

  return <span className={`wt-badge ${severity}`}>{title}</span>;
}

/** The heat map's columns from the read's starts: each step ends where the next starts, the last at the window's end. */
function columnsOf(data: WaitsByHour) {
  return data.starts.map((from, index) => ({ from, to: data.starts[index + 1] ?? data.to }));
}

/** A cell's readout: what the row means and how its step compares with the row's average step. */
function describeCell(cell: HeatCell, data: WaitsByHour): string[] {
  const row = data.rows[cell.rowIndex];

  if (!row) {
    return [];
  }

  const lines = [row.simple && row.simple !== row.category ? row.simple : categoryWords(row.category).words];

  if (cell.count !== null && row.averageSeconds && row.averageSeconds > 0) {
    const times = cell.count / row.averageSeconds;

    lines.push(`${times >= 10 ? Math.round(times) : times.toFixed(1)} times this row's average step`);
  }

  return lines;
}

/** The pick in words for its chip: the window, the rows, and the time waited in the picked cells. */
function pickWords(pick: CellPick, data: WaitsByHour | null): string {
  const first = data?.from ?? pick.from;
  const last = data?.to ?? pick.to;
  const window = `${momentOf(pick.from, first, last)}–${clockOf(pick.to)}`;
  const rows = pick.rows.length > 2 ? `${pick.rows.length} wait types` : pick.rows.join(", ");
  const start = Date.parse(pick.from);
  const end = Date.parse(pick.to);
  const waited = (data?.rows ?? [])
    .filter((row) => pick.rows.includes(row.key))
    .flatMap((row) =>
      row.cells.filter((_, index) => {
        const at = Date.parse(data?.starts[index] ?? "");

        return at >= start && at < end;
      }),
    )
    .reduce<number>((sum, seconds) => sum + (seconds ?? 0), 0);

  return waited > 0 ? `${window} · ${rows} · ${formatSpan(waited)}` : `${window} · ${rows}`;
}

/** A whole number with separators, or a dash. */
function count(value: number | null): string {
  return value === null ? "–" : value.toLocaleString("en-US");
}

/** A phrase with its first letter in capitals, to start a sentence. */
function capitalize(words: string): string {
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * Where the row of work SQL Server gives no query hash leads (VEY-244): a backup or a restore to the area that holds
 * the server's backups; anything else, such as DBCC, nowhere, as it has no page of its own. A statement's row is
 * left to the caller.
 *
 * @param row - The row.
 * @param engine - The engine.
 * @param server - The server.
 * @param backupsArea - The area that holds the server's backups in this look.
 * @param params - The address's query, whose range the lead keeps.
 * @returns The lead, null for a command with nowhere to go, or undefined for a statement.
 */
function commandLead(
  row: WaitedStatement,
  engine: string,
  server: string,
  backupsArea: string,
  params: URLSearchParams,
): { href: string; says: string } | null | undefined {
  if (!row.command) {
    return undefined;
  }

  return /^(BACKUP|RESTORE)\b/i.test(row.command)
    ? { href: areaHref(engine, server, backupsArea, params), says: "Click to open the server's backups" }
    : null;
}
