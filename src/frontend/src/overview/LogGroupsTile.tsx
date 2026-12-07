import { Link, useSearchParams } from "react-router";

import { api } from "../api/client";
import type { LogGroup, LogGroups } from "../api/types";
import { useShell } from "../app/shellContext";
import { explorePath } from "../explore/exploreAddress";
import { formatCount } from "../logs/format";
import { formatMeasure, groupLabel, groupQuery, measureWords, stageWords, withoutStage } from "../logs/groupWords";
import { useMetricData } from "../metrics/useMetricData";
import { carryTime } from "../time/carryTime";
import { TimeChart, type TimeSeries } from "../ui/instruments";
import { OverviewPanel } from "./OverviewPanel";

/** How many groups the tile draws and names; the rest are a click away in Explore. */
const shown = 4;

/** The groups' colours by rank, as Explore draws them. */
const palette = ["var(--accent)", "var(--metric-violet)", "var(--metric-teal)", "var(--metric-pink)"];

/** The window outside a shell, as in a component test: the last 24 hours. */
function outsideWindow(): { from: string; to: string } {
  return { from: new Date(Date.now() - 86_400_000).toISOString(), to: new Date().toISOString() };
}

/** Props for {@link LogGroupsTile}. */
export interface LogGroupsTileProps {
  /** The pinned query, with what it counts, such as `service:orders | count by Tenant`. */
  query: string;
  /** What the board reads now: the range and the environment, so a change counts again. */
  reading: string;
}

/**
 * A grouping of log lines pinned from Explore (ADR 0060 section 8, ADR 0046): the largest groups over the board's
 * range, stacked, or their measure, the four largest named in the legend. The tile reads the groups from their own endpoint, so
 * it shows only to people whose teams open the Logs area (ADR 0047); the title opens the grouping in Explore and each
 * group its lines, keeping the range.
 *
 * @param props - The query and what the board reads.
 * @returns The tile.
 */
export function LogGroupsTile({ query, reading }: LogGroupsTileProps) {
  const { status, time } = useShell();
  const [params] = useSearchParams();
  const { data, error } = useMetricData(`overview-log-groups-${query}-${reading}`, (signal) => {
    const window = time ? time.window() : outsideWindow();
    const asked = new URLSearchParams({ ...window, q: query });

    if (status.environment) {
      asked.set("environment", status.environment);
    }

    return api.logGroups(asked, signal);
  });
  const explore = (q: string) => {
    const next = new URLSearchParams();
    next.set("q", q);

    return carryTime(`${explorePath("logs")}?${next.toString()}`, params);
  };
  const linesOf = (groups: LogGroups, group: LogGroup) => {
    const narrowed = groupQuery(query, groups.stage, group.values);

    return narrowed === null ? null : explore(narrowed);
  };
  const terms = data ? withoutStage(query, data.stage) : "";

  return (
    <OverviewPanel
      title={data ? `Log lines ${stageWords(data.stage)}` : "Log groups"}
      to={explore(query)}
      help="A count of log lines pinned from Explore: the lines its query finds, by what follows its |, over the time range. The four largest groups are drawn, and each legend entry opens its lines; open the tile for every group, or a group for its lines. Remove it on Customize."
      meta={terms || "Every line"}
      foot={<Link to={explore(query)}>Every group in Explore →</Link>}
      flush
    >
      {error && (
        <p className="ov-empty" data-panel-empty>
          The lines could not be counted over this range; open the tile in Explore for why and how to narrow it.
        </p>
      )}
      {data &&
        (data.total === 0 ? (
          <p className="ov-empty" data-panel-empty>
            No line matches this query in the range.
          </p>
        ) : (
          <div className="ov-groups">
            <TimeChart
              title={`Log lines ${stageWords(data.stage)}`}
              kind={data.stage.measure ? "lines" : "bars"}
              series={series(data, (group) => linesOf(data, group))}
              format={data.stage.measure ? formatMeasure : formatCount}
              height={150}
            />
            {data.stage.measure && <p className="ov-groups-note">{measureWords(data.stage.measure)} per group</p>}
          </div>
        ))}
    </OverviewPanel>
  );
}

/** The tile's series: the four largest groups, each leading to its lines. */
function series(groups: LogGroups, linesOf: (group: LogGroup) => string | null): TimeSeries[] {
  const measure = groups.stage.measure;

  return groups.groups.slice(0, shown).map((group, index) => {
    const href = linesOf(group);

    return {
      name: groupLabel(group.values),
      color: palette[index] ?? "var(--accent)",
      points: groups.buckets.map((bucket) => ({
        at: bucket.start,
        value: measure ? (bucket.measures?.[index] ?? null) : (bucket.records[index] ?? 0),
      })),
      latest: measure ? (group.measure?.[measure.kind] ?? null) : group.records,
      lead: href ? { href, says: "Click to show this group's lines" } : null,
    };
  });
}
