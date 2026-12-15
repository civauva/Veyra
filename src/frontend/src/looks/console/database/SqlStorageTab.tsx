import { useSearchParams } from "react-router";
import { usePageParams } from "../../../ui/embedded";

import { rulePath } from "../../../alerts/rulePath";
import type { ServerOverview } from "../../../api/types";
import { formatBytes } from "../../../home/homeFormat";
import { databaseDetailId, showPart } from "../../../metrics/database/drill";
import { areaHref } from "../../../metrics/database/leads";
import { formatAmount } from "../../../metrics/metricFormat";
import { HelpTip } from "../../../ui/HelpTip";
import { useViewMode } from "../../../ui/ViewToggle";
import { DataTable, RankedBars, TimeChart, type TableColumn } from "../../../ui/instruments";
import { growthWords, seriesOver, SqlFigure, timeWords } from "./sqlParts";

/** Props for {@link SqlStorageTab}. */
export interface SqlStorageTabProps {
  /** The overview read. */
  overview: ServerOverview;
  /** The server as its alerts name it, its engine and server, for what a filling volume means and how to fix it. */
  block: string;
}

/** A volume's free share below which it is red, and below which it is amber, as the figures colour it. */
const volumeLevels = { bad: 0.15, warn: 0.25 };

/**
 * A SQL Server's storage (VEY-75, reference screenshots 3 and 8): size and its growth over 24 hours, 7 days, and 30
 * days, the total over 30 days, the volumes, and the largest databases. Simple keeps the figures that say whether it
 * has room and the volumes; the growth chart and the largest databases are Advanced (VEY-242). Files, settings, and
 * checks per database follow below, from the area every look shares; a database here opens its details there.
 *
 * The growth chart's moments are days of the last 30, a size each: nothing more stands behind one, so they show their
 * value and lead nowhere. A volume running out leads to what it means and how to fix it.
 */
export function SqlStorageTab({ overview, block }: SqlStorageTabProps) {
  const { engine = "", server = "" } = usePageParams();
  const [params] = useSearchParams();
  const [mode] = useViewMode();
  const storage = overview.storage;
  // The sizes open the largest databases, which Advanced lists; Simple opens the volumes they fill instead.
  const sizesPart = mode === "advanced" ? "sq-largest-card" : "sq-volumes-card";
  const fullest = [...storage.volumes].sort((a, b) => a.freeRatio - b.freeRatio)[0];
  const monthStart = new Date(Date.parse(overview.to) - 30 * 86_400_000).toISOString();
  const columns: TableColumn<ServerOverview["storage"]["largest"][number]>[] = [
    { key: "database", title: "Database", cell: (one) => one.database },
    { key: "size", title: "Size", align: "end", cell: (one) => formatBytes(one.bytes) },
    {
      key: "growth24h",
      title: "Growth 24 h",
      align: "end",
      cell: (one) => growthWords(one.growth24hBytes, formatBytes),
    },
    {
      key: "growth7d",
      title: "Growth 7 d",
      align: "end",
      priority: 2,
      cell: (one) => growthWords(one.growth7dBytes, formatBytes),
    },
  ];

  return (
    <>
      <section className="sq-figures sq-figures-five" aria-label="Figures">
        <SqlFigure
          icon="database"
          label="Database size"
          value={formatAmount(storage.totalBytes)}
          detail={`${overview.inventory.length} databases`}
          line={storage.line}
          help="Data and log files of every database together."
          onOpen={() => showPart(sizesPart)}
        />
        <SqlFigure
          icon="growth"
          label="Growth, 24 h"
          value={growthWords(storage.growth24hBytes, formatBytes)}
          detail="since yesterday"
          help="How much the databases grew in the last 24 hours."
          onOpen={() => showPart(sizesPart)}
        />
        <SqlFigure
          advanced
          icon="growth"
          label="Growth, 7 days"
          value={growthWords(storage.growth7dBytes, formatBytes)}
          detail={storage.growth7dBytes === null ? undefined : `${formatBytes(storage.growth7dBytes / 7)} a day`}
          help="How much the databases grew in the last 7 days, and what that is a day."
          onOpen={() => showPart("sq-growth-card")}
        />
        <SqlFigure
          advanced
          icon="growth"
          label="Growth, 30 days"
          value={growthWords(storage.growth30dBytes, formatBytes)}
          detail="kept 30 days"
          help="How much the databases grew in the last 30 days, as long as sizes are kept."
          onOpen={() => showPart("sq-growth-card")}
        />
        <SqlFigure
          icon="disk"
          label={fullest ? `Volume ${fullest.name} free` : "Volumes"}
          value={fullest ? `${Math.round(fullest.freeRatio * 100)}%` : "—"}
          detail={
            fullest?.daysUntilFull == null ? "not filling" : `full in ~${timeWords(fullest.daysUntilFull * 86_400)}`
          }
          tone={
            fullest && fullest.freeRatio < volumeLevels.bad
              ? "bad"
              : fullest && fullest.freeRatio < volumeLevels.warn
                ? "warn"
                : undefined
          }
          help="The fullest volume that holds database files, and when it fills at the pace of the last days."
          onOpen={() => showPart("sq-volumes-card")}
        />
      </section>

      <div className="sq-row sq-row-main">
        {/* Growth is a history, Advanced; Simple's one chart is the volumes filling (ADR 0058). */}
        <section id="sq-growth-card" className="cn-card advanced-only" aria-labelledby="sq-growth" tabIndex={-1}>
          <header>
            <h2 id="sq-growth">Database storage growth</h2>
            <HelpTip label="Database storage growth">
              The size of every database together at the end of each of the last 30 days.
            </HelpTip>
            <span className="cn-meta">last 30 days</span>
          </header>
          <div className="sq-chart">
            <TimeChart
              title="Database size over 30 days"
              format={(value) => formatBytes(value)}
              height={200}
              tallest={360}
              series={[
                seriesOver("Total size", "var(--accent)", storage.line, { from: monthStart, to: overview.to }, true),
              ]}
              moment={() => null}
            />
          </div>
        </section>
        <section id="sq-volumes-card" className="cn-card" aria-labelledby="sq-volumes" tabIndex={-1}>
          <header>
            <h2 id="sq-volumes">Volume capacity</h2>
            <HelpTip label="Volume capacity">
              Each volume that holds database files: how full it is, its free space, and when it fills at the pace of
              the last days. Amber under 25% free, red under 15%; a volume running out opens what it means and how to
              fix it.
            </HelpTip>
            <span className="cn-meta">{storage.volumes.length} volumes</span>
          </header>
          <div className="sq-pad">
            <RankedBars
              title="Volume capacity"
              items={storage.volumes.map((volume) => ({
                key: volume.name,
                label: volume.name,
                detail: [
                  `${Math.round(volume.freeRatio * 100)}% free`,
                  `${formatBytes(volume.freeBytes)} of ${formatBytes(volume.sizeBytes)}`,
                  volume.daysUntilFull === null ? null : `full in ~${timeWords(volume.daysUntilFull * 86_400)}`,
                ]
                  .filter(Boolean)
                  .join(" · "),
                value: (1 - volume.freeRatio) * 100,
                tone:
                  volume.freeRatio < volumeLevels.bad
                    ? "critical"
                    : volume.freeRatio < volumeLevels.warn
                      ? "warning"
                      : "accent",
              }))}
              format={(used) => `${Math.round(used)}% used`}
              max={100}
              bar={(item) =>
                // A volume running out leads to what it means and how to fix it (VEY-83); the others stand for no more.
                item.tone === "accent"
                  ? null
                  : {
                      href: rulePath("db-volume-space", { kind: "database", name: block, part: item.key }) + "#fix",
                      says: "Click to see how to fix it",
                    }
              }
            />
          </div>
        </section>
      </div>

      {/* An inventory of databases, Advanced (VEY-242): Simple keeps the figures, the volumes, and the findings. */}
      <section id="sq-largest-card" className="cn-card advanced-only" aria-labelledby="sq-largest" tabIndex={-1}>
        <header>
          <h2 id="sq-largest">Largest databases</h2>
          <HelpTip label="Largest databases">
            The largest databases with their growth over 24 hours and 7 days. A database opens its files, settings, and
            checks below.
          </HelpTip>
        </header>
        <DataTable
          label="Largest databases"
          columns={columns}
          rows={storage.largest}
          rowKey={(one) => one.database}
          row={(one) => ({
            href: areaHref(engine, server, "storage", params, { hash: databaseDetailId(one.database) }),
            says: "Click to see its files and settings",
          })}
          sort={null}
        />
      </section>
    </>
  );
}
