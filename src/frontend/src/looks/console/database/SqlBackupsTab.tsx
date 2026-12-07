import { Link, useLocation, useSearchParams } from "react-router";
import { usePageParams } from "../../../ui/embedded";

import { rulePath } from "../../../alerts/rulePath";
import type { BackupType, ServerBackups } from "../../../api/types";
import { formatBytes } from "../../../home/homeFormat";
import { formatClock } from "../../../logs/format";
import { databaseDetailId, showPart } from "../../../metrics/database/drill";
import { areaHref } from "../../../metrics/database/leads";
import { useSystemShown } from "../../../metrics/database/SystemFilter";
import { useServerBackupsOf } from "../../../metrics/database/useServerOverview";
import { localDay, localDayName, shortDate } from "../../../time/zone";
import { HelpTip } from "../../../ui/HelpTip";
import { useViewMode } from "../../../ui/ViewToggle";
import { DataTable, DayGrid, PickChip, TimeChart, type Lead, type TableColumn } from "../../../ui/instruments";
import { backupGridDays, dayRange, isDay } from "./backupDays";
import { SqlFigure, timeWords } from "./sqlParts";

/** Props for {@link SqlBackupsTab}. */
export interface SqlBackupsTabProps {
  /** The backups of the range, or null while they are read. */
  backups: ServerBackups | null;
  /** Why they could not be read, or null. */
  error: string | null;
  /** The server as its alerts name it, its engine and server, for what a late backup means and how to fix it. */
  block: string;
}

/** One backup of the history. */
type Backup = ServerBackups["backups"][number];

/** One database's freshness. */
type Freshness = ServerBackups["freshness"][number];

/** One database's row of the 7-day grid. */
type GridRow = ServerBackups["grid"]["databases"][number];

/** The layers of the backup time per day, by type, each with its colour and its seconds of a day. */
const layers: { name: string; color: string; seconds: (day: ServerBackups["days"][number]) => number }[] = [
  { name: "Full", color: "var(--accent)", seconds: (day) => day.full.seconds },
  { name: "Differential", color: "var(--info-fg)", seconds: (day) => day.differential.seconds },
  { name: "Log", color: "var(--cn-violet, #a78bfa)", seconds: (day) => day.log.seconds },
];

/** The address's key of the day whose backups are listed. */
const dayKey = "day";

/** The types in words. */
const typeNames: Record<BackupType, string> = { full: "Full", differential: "Differential", log: "Log" };

/** The freshness states in words, with their pill. */
const stateWords = {
  ok: ["OK", "ok"],
  warning: ["Due", "warn"],
  critical: ["Overdue", "bad"],
  ignored: ["Ignored", "off"],
} as const;

/**
 * A SQL Server's backups (VEY-75, reference screenshot 8): freshness per database against the backup rules, time per
 * day by type, the last 7 days, and each backup of the range (ADR 0025).
 *
 * A day of the grid or of the chart lists that day's backups below, read from the server for that day (ADR 0058). The
 * day is in the address as `day=YYYY-MM-DD`, a UTC day as the server counts them, and shows as a chip that clears it;
 * the shared range never changes. A database opens its details in Storage.
 */
export function SqlBackupsTab({ backups, error, block }: SqlBackupsTabProps) {
  const { engine = "", server = "" } = usePageParams();
  const [params, setParams] = useSearchParams();
  const [mode] = useViewMode();
  const { pathname } = useLocation();
  const [system] = useSystemShown();
  const asked = params.get(dayKey);
  const day = isDay(asked) ? asked : null;
  const ofDay = useServerBackupsOf(engine, server, day ? dayRange(day) : null, system);

  if (error && !backups) {
    return (
      <p className="cn-error" role="alert">
        Could not read the backups: {error}
      </p>
    );
  }

  if (!backups) {
    return <p className="cn-empty">Reading the backup history…</p>;
  }

  if (backups.selfManaged) {
    return (
      <p className="cn-empty">
        This platform backs up its databases by itself and keeps no backup history Veyra can read. Its portal shows the
        restore points.
      </p>
    );
  }

  /** This area with a day's backups listed, keeping everything else the address holds. */
  function dayLead(date: string): Lead {
    const next = new URLSearchParams(params);

    next.set(dayKey, date);

    return { href: `${pathname}?${next.toString()}`, says: "Click to list that day's backups" };
  }

  /** Takes the day out, so the history lists the whole range again. */
  function clearDay() {
    const next = new URLSearchParams(params);

    next.delete(dayKey);
    setParams(next);
  }

  /** A database's details in Storage, where its files, settings, and backups are. */
  function databaseLead(database: string): Lead {
    return {
      href: areaHref(engine, server, "storage", params, { hash: databaseDetailId(database) }),
      says: "Click to see its files and settings",
    };
  }

  const late = backups.freshness.filter((one) => one.state === "critical" || one.state === "warning");
  const counted = backups.freshness.filter((one) => one.state !== "ignored");
  const counts = (type: BackupType) => backups.backups.filter((one) => one.type === type).length;
  const fulls = backups.backups.filter((one) => one.type === "full");
  const fullSeconds = fulls.length > 0 ? fulls.reduce((sum, one) => sum + one.seconds, 0) / fulls.length : null;
  const policy = backups.freshness[0]?.policy;
  const dayName = (date: string) => localDayName(date, new Date(backups.to));
  const listed = day ? ofDay.data : backups;
  const freshnessColumns: TableColumn<Freshness>[] = [
    { key: "database", title: "Database", cell: (one) => one.database },
    {
      key: "full",
      title: "Full",
      align: "end",
      cell: (one) => (
        <span className={one.state === "critical" ? "cn-bad" : undefined}>{timeWords(one.fullAgeSeconds)}</span>
      ),
    },
    { key: "diff", title: "Diff", align: "end", priority: 2, cell: (one) => timeWords(one.diffAgeSeconds) },
    { key: "log", title: "Log", align: "end", cell: (one) => timeWords(one.logAgeSeconds) },
    { key: "recovery", title: "Recovery", priority: 3, cell: (one) => one.recoveryModel ?? "—" },
    {
      key: "policy",
      title: "Policy",
      cell: (one) =>
        one.state === "critical" || one.state === "warning" ? (
          // A late backup leads to what it means and how to fix it (VEY-83); the link is the cell's own control.
          <span data-controls="">
            <Link
              className={`cn-pill ${stateWords[one.state][1]}`}
              to={rulePath("db-backup-age", { kind: "database", name: block, part: one.database }) + "#fix"}
              title={`How to fix the backups of ${one.database}`}
            >
              {stateWords[one.state][0]}
            </Link>
          </span>
        ) : (
          <span className={`cn-pill ${stateWords[one.state][1]}`}>{stateWords[one.state][0]}</span>
        ),
    },
  ];
  const gridColumns: TableColumn<GridRow>[] = [
    { key: "database", title: "Database", cell: (row) => row.database },
    ...backups.grid.days.map((date, index): TableColumn<GridRow> => ({
      key: date,
      title: dayName(date),
      // The newest days matter most; the oldest go first on narrow screens.
      priority: index < 2 ? 3 : index < 4 ? 2 : 1,
      cell: (row) => {
        const cell = row.cells[index];

        return (
          cell && (
            <>
              {cell.full && <span className="sq-bk full">F</span>}
              {cell.differential && <span className="sq-bk diff">D</span>}
              {cell.log > 0 && <span className="sq-bk log">L·{cell.log}</span>}
            </>
          )
        );
      },
    })),
  ];
  const historyColumns: TableColumn<Backup>[] = [
    {
      key: "finished",
      title: "Finished",
      cell: (one) =>
        `${localDay(one.finishedAt) === localDay(backups.to) ? "" : `${shortDate(one.finishedAt)} `}${formatClock(one.finishedAt)}`,
    },
    { key: "database", title: "Database", main: true, cell: (one) => one.database },
    { key: "type", title: "Type", cell: (one) => `${typeNames[one.type]}${one.copyOnly ? " (copy)" : ""}` },
    { key: "took", title: "Took", align: "end", priority: 2, cell: (one) => timeWords(one.seconds) },
    {
      key: "size",
      title: "Size",
      align: "end",
      priority: 2,
      cell: (one) => (one.bytes === null ? "—" : formatBytes(one.compressedBytes ?? one.bytes)),
    },
    { key: "device", title: "Device", priority: 3, cell: (one) => one.device ?? "—" },
  ];

  return (
    <>
      <section className="sq-figures sq-figures-five" aria-label="Figures">
        <SqlFigure
          icon="database"
          label="Databases backed up"
          value={
            <>
              {counted.length - late.length}
              <small> / {counted.length}</small>
            </>
          }
          detail={late.length > 0 ? `${late.map((one) => one.database).join(", ")} late` : "every one on time"}
          tone={late.some((one) => one.state === "critical") ? "bad" : late.length > 0 ? "warn" : undefined}
          help="Databases whose backups are as recent as the backup alert rules ask, of those the rules watch."
          onOpen={() => showPart("sq-freshness-card")}
        />
        <SqlFigure
          icon="archive"
          label="Backups in the range"
          value={backups.backups.length.toLocaleString("en")}
          detail={`${counts("full")} full · ${counts("differential")} diff · ${counts("log")} log`}
          help="Backups that finished in the top bar's range, by type, from the server's backup history."
          // The history is Advanced; Simple has each database's freshness.
          onOpen={() => showPart(mode === "advanced" ? "sq-history-card" : "sq-freshness-card")}
        />
        <SqlFigure
          advanced
          icon="clock"
          label="Full backup time"
          value={timeWords(fullSeconds)}
          detail="on average in the range"
          help="How long a full backup took on average. A rise points at slower storage or a larger database."
          onOpen={() => showPart("sq-duration-card")}
        />
        <SqlFigure
          advanced
          icon="disk"
          label="Backed up"
          value={formatBytes(backups.backups.reduce((sum, one) => sum + (one.compressedBytes ?? one.bytes ?? 0), 0))}
          detail="written in the range"
          help="What the backups of the range wrote, compressed where they were."
          onOpen={() => showPart("sq-history-card")}
        />
        <SqlFigure
          advanced
          icon="layers"
          label="Copy-only backups"
          value={backups.backups.filter((one) => one.copyOnly).length}
          detail="outside the chain"
          help="Backups taken with COPY_ONLY, which leave the regular chain of differential and log backups alone."
          onOpen={() => showPart("sq-history-card")}
        />
      </section>

      <div className="sq-row sq-row-main">
        <section id="sq-freshness-card" className="cn-card" aria-labelledby="sq-freshness" tabIndex={-1}>
          <header>
            <h2 id="sq-freshness">Backup freshness</h2>
            <HelpTip label="Backup freshness">
              Each database&apos;s newest full, differential, and log backup against the policy, worst first. The policy
              uses the backup alert rules&apos; thresholds. A database that never had a full backup counts as overdue
              here. A late one opens how to fix it; a database opens its details in Storage.
            </HelpTip>
            {policy && <span className="cn-meta">{policy}</span>}
          </header>
          <DataTable
            label="Backup freshness per database"
            columns={freshnessColumns}
            rows={backups.freshness}
            rowKey={(one) => one.database}
            row={(one) => databaseLead(one.database)}
            sort={null}
          />
        </section>
        <section id="sq-duration-card" className="cn-card advanced-only" aria-labelledby="sq-duration" tabIndex={-1}>
          <header>
            <h2 id="sq-duration">Backup time per day</h2>
            <HelpTip label="Backup time per day">
              How long the backups of each day took together, stacked by type. A day lists its backups below.
            </HelpTip>
          </header>
          {backups.days.length > 0 && (
            <div className="sq-chart">
              <TimeChart
                title="Backup minutes per day"
                kind="bars"
                format={(minutes) => `${Math.round(minutes)} min`}
                series={layers.map((layer) => ({
                  name: layer.name,
                  color: layer.color,
                  points: backups.days.map((one) => ({
                    at: `${one.day}T00:00:00.000Z`,
                    value: layer.seconds(one) / 60,
                  })),
                }))}
                moment={(moment) => dayLead(moment.at.slice(0, 10))}
              />
            </div>
          )}
        </section>
      </div>

      <div className="sq-row sq-row-main">
        <section id="sq-grid-card" className="cn-card advanced-only" aria-labelledby="sq-grid" tabIndex={-1}>
          <header>
            <h2 id="sq-grid">The last 7 days</h2>
            <HelpTip label="The last 7 days">
              How many backups ran on each of the last 7 days, today red or amber when a database is late, and a day
              without any amber. A day lists its backups below. Under it, which backups each database had each day: F
              for full, D for differential, and the number of log backups. Days are UTC days, as the server counts them.
            </HelpTip>
          </header>
          <div className="sq-pad">
            <DayGrid title="Backups per day" days={backupGridDays(backups)} day={(one) => dayLead(one.date)} />
          </div>
          <DataTable
            label="Backups per database and day"
            columns={gridColumns}
            rows={backups.grid.databases}
            rowKey={(row) => row.database}
            row={(row) => databaseLead(row.database)}
            sort={null}
          />
        </section>
        <section id="sq-history-card" className="cn-card advanced-only" aria-labelledby="sq-history" tabIndex={-1}>
          <header>
            <h2 id="sq-history">{day ? `Backups · ${dayName(day)}` : "Backup history"}</h2>
            <HelpTip label="Backup history">
              Each backup of the range, newest first: when it finished, how long it took, what it wrote, and where. A
              day picked above lists that day&apos;s backups instead; the chip clears it.
            </HelpTip>
            {day && <PickChip label={dayName(day)} onClear={clearDay} />}
            {listed && (
              <span className="cn-meta">{`${listed.backups.length} ${day ? "that day" : "in the range"}`}</span>
            )}
          </header>
          {day && ofDay.error && !ofDay.data ? (
            <p className="cn-error" role="alert">
              Could not read the backups of {dayName(day)}: {ofDay.error}
            </p>
          ) : !listed ? (
            <p className="cn-empty">Reading the backups of {day ? dayName(day) : "the range"}…</p>
          ) : (
            <div className="sq-history">
              <DataTable
                label={day ? `Backups · ${dayName(day)}` : "Backups of the range"}
                columns={historyColumns}
                rows={listed.backups.slice(0, 100)}
                rowKey={(one) => `${one.database}-${one.finishedAt}-${one.type}`}
                row={(one) => databaseLead(one.database)}
                sort={null}
                empty={day ? "No backup finished that day." : "No backup finished in the range."}
              />
            </div>
          )}
        </section>
      </div>
    </>
  );
}
