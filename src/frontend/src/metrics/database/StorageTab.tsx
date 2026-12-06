import { useRef, useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router";

import { api } from "../../api/client";
import type { DatabaseFile, DatabaseStorage, DatabaseVolume, PlanWarning, StorageView } from "../../api/types";
import { rulePath } from "../../alerts/rulePath";
import { DataTable, RankedBars, type RankedItem, type TableColumn } from "../../ui/instruments";
import { useHashPulse } from "../../ui/useHashPulse";
import { formatAmount, formatSpan } from "../metricFormat";
import { useMetricData } from "../useMetricData";
import { databaseDetailId, databaseRowId } from "./drill";
import { partHref, useOpenOnHash } from "./HashTarget";
import { PanelHead } from "./helpNames";
import { copyText } from "./liveFormat";
import { SystemHidden, useSystemShown } from "./SystemFilter";
import { unreadText } from "./unread";

/** Props for {@link StorageTab}. */
export interface StorageTabProps {
  /** The engine. */
  engine: string;
  /** The server. */
  server: string;
  /** Whether the Advanced view is on. */
  advanced: boolean;
  /** Whether the login lacks a permission this tab needs, so an empty answer proves nothing (VEY-58). */
  blind?: boolean;
  /**
   * Whether the screen lists the databases above, each row a target of its name's hash, as Forecast's Databases tab
   * does; a finding in the Simple view then leads to its row. Console's Storage area has no such list.
   */
  listed?: boolean;
}

/**
 * The storage part of a SQL Server's Databases tab (ADR 0020, areas 6 to 8): what needs doing, in words with the
 * statement to run; the volumes and when they fill; and in the Advanced view each database's settings, files, log,
 * backups, and integrity. A database named in a finding leads to its details, which an address naming them opens,
 * scrolls to, and pulses (ADR 0058, "Drilling in").
 */
export function StorageTab({ engine, server, advanced, blind = false, listed = false }: StorageTabProps) {
  const [systemShown] = useSystemShown();
  // The server leaves out its own databases, such as msdb, and their findings unless System is on (VEY-64, VEY-66).
  const { data, notFound, error } = useMetricData(
    `storage-${engine}-${server}`,
    (signal) => api.databaseStorage(engine, server, systemShown, signal),
    { choices: String(systemShown) },
  );

  if (notFound) {
    return (
      <p className="metrics-empty">
        The agent has not sent a storage read yet; it reads files, logs, backups, and integrity every 5 minutes.
      </p>
    );
  }

  if (!data) {
    return error ? (
      <p className="metrics-error" role="alert">
        Storage could not be loaded: {error}
      </p>
    ) : null;
  }

  // The server merges the findings and ranks them, each with its database so it can lead to it (VEY-62, VEY-68).
  const findings = data.needsDoing;

  return (
    <>
      <section className="metric-panel" aria-labelledby="storage-findings">
        <PanelHead
          id="storage-findings"
          name="Needs doing"
          help={
            "What Veyra found in the databases' files, logs, backups, and integrity checks, " +
            "worst first, each with the statement to run. Read every 5 minutes from " +
            "sys.databases, sys.master_files, sys.dm_db_log_stats, and msdb's backup history. " +
            "Nothing here means they all look right."
          }
        >
          <span>files, logs, backups, and integrity</span>
        </PanelHead>
        {findings.length === 0 ? (
          <p className="metrics-empty">
            {blind
              ? unreadText
              : data.hiddenFindings.count > 0
                ? "Nothing on the applications' databases."
                : "Nothing: files, logs, backups, and integrity checks all look right."}
          </p>
        ) : (
          <ul className="live-findings">
            {findings.map(({ finding, database }, index) => (
              <FindingItem key={`${finding.kind}-${index}`} finding={finding}>
                {database !== null && (advanced || listed) && <DatabaseLink name={database} advanced={advanced} />}
              </FindingItem>
            ))}
          </ul>
        )}
        <SystemHidden hidden={data.hiddenFindings} noun="finding" />
      </section>

      <Volumes data={data} block={`${engine} ${server}`} />

      {advanced && (
        <section className="metric-panel" aria-labelledby="storage-detail">
          <PanelHead
            id="storage-detail"
            name="Each database"
            help={
              "Each database's settings, log, backups, integrity, and files, read every 5 " +
              "minutes; open one to see them. Look for auto close or auto shrink on, page " +
              "verify not CHECKSUM, a log that waits to be reused, a log backup over an hour " +
              "old in full recovery, a last good CHECKDB over 8 days ago, and growth set in " +
              "percent."
            }
          >
            <span>settings, files, log, backups, integrity</span>
          </PanelHead>
          {data.databases.map((database) => (
            <DatabaseDetail key={database.name} database={database} />
          ))}
          <SystemHidden hidden={data.hiddenDatabases} noun="database" />
        </section>
      )}
    </>
  );
}

/** The volume rule's levels of use: amber from 85% and red from 95%. */
const volumeCaution = 0.85;
const volumeWarning = 0.95;

/** Props for {@link Volumes}. */
interface VolumesProps {
  /** The storage read. */
  data: StorageView;
  /** The server as alerts name it, engine and server, for the volume rule's page. */
  block: string;
}

/**
 * The volumes that hold database files, as bars of how full each is, in the server's order, and when each fills. A
 * volume at the rule's levels leads to what that means and how to fix it (VEY-83); the others stand for nothing more.
 */
function Volumes({ data, block }: VolumesProps) {
  if (data.volumes.length === 0) {
    return null;
  }

  const items: RankedItem[] = data.volumes.map((volume) => ({
    key: volume.volume,
    label: volume.volume,
    detail: volumeWords(volume),
    value: volume.usedRatio,
    tone: volume.usedRatio >= volumeWarning ? "critical" : volume.usedRatio >= volumeCaution ? "warning" : "accent",
  }));

  return (
    // An inventory of the disks: Advanced (ADR 0058).
    <section className="metric-panel advanced-only" aria-labelledby="storage-volumes">
      <PanelHead
        id="storage-volumes"
        name="Volumes"
        help={
          "The disks that hold database files, with their free space and when each fills at " +
          "the pace of the last week, from sys.dm_os_volume_stats, read every 5 minutes. " +
          "Amber from 85% used and red from 95%, the volume rule's levels. A full volume " +
          "stops its databases from growing, and writes fail."
        }
      >
        <span>share in use, of the disks that hold database files</span>
      </PanelHead>
      <RankedBars
        title="Volumes"
        items={items}
        format={(value) => `${Math.round(value * 100)}%`}
        max={1}
        shares={false}
        bar={(item) =>
          item.value >= volumeCaution
            ? {
                href: `${rulePath("db-volume-space", { kind: "database", name: block, part: item.key })}#fix`,
                says: "Click to see what it means and how to fix it",
              }
            : null
        }
      />
    </section>
  );
}

/** A volume's free space and when it fills, in a few words. */
function volumeWords(volume: DatabaseVolume): string {
  const fills = volume.daysUntilFull === null ? "not filling" : `full in ${Math.round(volume.daysUntilFull)} days`;

  return `${formatAmount(volume.freeBytes)} free of ${formatAmount(volume.sizeBytes)} · ${fills}`;
}

/** Props for {@link DatabaseLink}. */
interface DatabaseLinkProps {
  /** The database. */
  name: string;
  /** Whether the Advanced view is on, where the database's details are on the tab. */
  advanced: boolean;
}

/**
 * Leads from a finding to its database (VEY-62, ADR 0058): in the Advanced view to its details, opened; in the Simple
 * view to its row in the list of databases. The link keeps the address and adds the part's hash, so Back returns.
 */
function DatabaseLink({ name, advanced }: DatabaseLinkProps) {
  const location = useLocation();
  const target = advanced ? databaseDetailId(name) : databaseRowId(name);

  return (
    <Link
      className="link-button"
      to={partHref(location, target)}
      aria-label={advanced ? `See ${name}'s details` : `See ${name} in the list`}
    >
      See {name} ›
    </Link>
  );
}

/** The columns of a database's files; a file stands for nothing more, so its row leads nowhere. */
const fileColumns: TableColumn<DatabaseFile>[] = [
  { key: "name", title: "File", cell: (file) => file.name },
  { key: "type", title: "Type", cell: (file) => file.type, priority: 2 },
  { key: "volume", title: "Volume", cell: (file) => <span className="mono">{file.volume}</span> },
  { key: "size", title: "Size", cell: (file) => formatAmount(file.sizeBytes), align: "end" },
  { key: "growth", title: "Growth", cell: (file) => file.growth, priority: 2 },
  { key: "maximum", title: "Maximum", cell: (file) => file.maxSize, priority: 3 },
];

/**
 * One database's details, folded until opened. An address naming them opens them, scrolls to them, and pulses them, as
 * a finding, a database's row, or Console's Overview leads here.
 */
function DatabaseDetail({ database }: { database: DatabaseStorage }) {
  const id = databaseDetailId(database.name);
  const part = useRef<HTMLDetailsElement>(null);
  const age = (seconds: number | null) => (seconds === null ? "never" : `${formatSpan(seconds)} ago`);

  // Opened first, so the pulse that follows shows the details rather than a closed summary.
  useOpenOnHash(id, part);
  useHashPulse(id, part, true);

  return (
    <details ref={part} className="storage-database db-drill-target" id={id} tabIndex={-1}>
      <summary>
        <b>{database.name}</b>{" "}
        <small className="faint">
          {database.state.toLowerCase()} · {database.recoveryModel.toLowerCase()} recovery
          {database.findings.length > 0 ? ` · ${database.findings.length} to look at` : ""}
        </small>
      </summary>
      <dl className="live-facts">
        <dt>Settings</dt>
        <dd>
          compatibility {database.compatibility} · page verify {database.pageVerify.toLowerCase()} · auto close{" "}
          {database.autoClose ? "on" : "off"} · auto shrink {database.autoShrink ? "on" : "off"} · read committed
          snapshot {database.readCommittedSnapshot ? "on" : "off"} ·{" "}
          {database.encrypted ? "encrypted" : "not encrypted"}
        </dd>
        <dt>Log</dt>
        <dd>
          {database.logUsedRatio === null ? "–" : `${Math.round(database.logUsedRatio * 100)}% in use`} ·{" "}
          {database.virtualLogFiles ?? "–"} virtual log files · waits for{" "}
          {database.logReuseWait.replaceAll("_", " ").toLowerCase() || "nothing"}
        </dd>
        <dt>Backups</dt>
        <dd>
          full {age(database.fullBackupAgeSeconds)}
          {database.lastFullSeconds !== null && ` (took ${formatSpan(database.lastFullSeconds)}`}
          {database.lastFullBytes !== null && `, ${formatAmount(database.lastFullBytes)}`}
          {database.lastFullSeconds !== null && ")"} · differential {age(database.diffBackupAgeSeconds)} · log{" "}
          {database.logBackupAgeSeconds === null ? "not needed" : age(database.logBackupAgeSeconds)}
          {database.logChainBroken && " · the log chain has a gap"}
        </dd>
        {database.lastFullDestination && (
          <>
            <dt>Backed up to</dt>
            <dd className="mono">{database.lastFullDestination}</dd>
          </>
        )}
        <dt>Integrity</dt>
        <dd>
          last good CHECKDB {age(database.checkdbAgeSeconds)} · {database.damagedPages} damaged pages
        </dd>
      </dl>
      <DataTable
        label={`Files of ${database.name}`}
        columns={fileColumns}
        rows={database.files}
        rowKey={(file) => file.name}
        row={() => null}
        sort={null}
      />
    </details>
  );
}

/** Props for {@link FindingItem}. */
export interface FindingItemProps {
  /** The finding. */
  finding: PlanWarning;
  /** Where it leads, such as its database (VEY-62), after what to do. */
  children?: ReactNode;
}

/** A finding with what to do, the statement to copy, and where it leads. */
export function FindingItem({ finding, children }: FindingItemProps) {
  const [copied, setCopied] = useState(false);

  return (
    <li className={`live-finding ${finding.severity}`}>
      <i aria-hidden="true" />
      <div>
        <b>{finding.title}</b>
        <p>
          {finding.detail} {finding.fix}
        </p>
        {finding.script && (
          <div className="live-actions">
            <code className="live-text">{finding.script}</code>
            <button
              type="button"
              className="button small"
              onClick={() => void copyText(finding.script ?? "").then(setCopied)}
            >
              {copied ? "Copied" : "Copy the statement"}
            </button>
          </div>
        )}
        {children && <div className="live-actions">{children}</div>}
      </div>
    </li>
  );
}
