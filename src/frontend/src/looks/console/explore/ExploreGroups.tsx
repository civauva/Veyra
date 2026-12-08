import { Link, useLocation, useSearchParams } from "react-router";

import type { LogGroup, LogGroups, LogQueryStage } from "../../../api/types";
import { useShell } from "../../../app/shellContext";
import { windowWords } from "../../../explore/sentences";
import { formatCount } from "../../../logs/format";
import { formatMeasure, groupLabel, groupQuery, measureWords, stageWords } from "../../../logs/groupWords";
import { bucketWindow, filtersFromUrl } from "../../../logs/logFilters";
import { narrowHref } from "../../../logs/queryRefusal";
import { QueryRefused } from "../../../logs/QueryRefused";
import { useLogGroups } from "../../../logs/useLogGroups";
import { usePinGrouping } from "../../../logs/usePinGrouping";
import { sliceHref } from "../../../time/sliceHref";
import { HelpTip } from "../../../ui/HelpTip";
import {
  RankedBars,
  TimeChart,
  type LeadOf,
  type RankedItem,
  type TimeMoment,
  type TimeSeries,
} from "../../../ui/instruments";
import { useKeptSimple, useViewMode } from "../../../ui/ViewToggle";

/** How many groups Simple names: a short list (ADR 0058). */
const shortList = 4;

/** The groups' colours, by rank, as CSS variables of the theme; red and amber are left to errors and warnings. */
const palette = [
  "var(--accent)",
  "var(--metric-violet)",
  "var(--metric-teal)",
  "var(--metric-pink)",
  "var(--ok-fg)",
  "rgb(var(--nav-logs))",
  "var(--debug-fg)",
  "var(--info-fg)",
];

/** The rest's colour: quieter than any group. */
const restColor = "var(--faint)";

/** Props for {@link ExploreGroups}. */
export interface ExploreGroupsProps {
  /** The query's stage, as the server parsed it. */
  stage: LogQueryStage;
}

/**
 * The groups of Explore's Logs tab (ADR 0060 section 8): the lines a query finds counted by the fields of its stage,
 * as Seq's `select count(*) group by`. One sentence names the largest group; a chart stacks the groups over the range,
 * or draws the measure of each; Simple names the four largest, Advanced lists every group the server sent with its
 * share and, for a measure, its figures. Every bar, legend entry, and row opens the group's lines, keeping the range.
 *
 * @param props - The stage.
 */
export function ExploreGroups({ stage }: ExploreGroupsProps) {
  const [mode] = useViewMode();
  const [params] = useSearchParams();
  const { pathname } = useLocation();
  const { status, time } = useShell();
  const filters = filtersFromUrl(params);
  const simple = mode === "simple";
  const read = useLogGroups(filters, status.environment, time?.live ?? false);
  const groups = read.groups;
  const window = windowWords(read.from, read.to, new Date());

  /** The address of a group's lines: the same tab and range, the query narrowed to its values without the stage. */
  function linesOf(group: LogGroup): string | null {
    const query = groupQuery(filters.query, stage, group.values);

    if (query === null) {
      return null;
    }

    const next = new URLSearchParams(params);
    next.set("q", query);

    return `${pathname}?${next.toString()}`;
  }

  /** Where a bar of the chart leads: its slice of the range, with the grouping kept. */
  const slice: LeadOf<TimeMoment> = (moment) => {
    const bucket = groups?.buckets[moment.index];

    return bucket && groups
      ? {
          href: sliceHref(pathname, bucketWindow(bucket.start, groups.bucketSeconds, read.to), params),
          says: "Click to count only this slice",
        }
      : null;
  };

  return (
    <section className="ex-groups" aria-label="Groups" data-assistant-part="groups">
      <p className="ex-sentence" aria-live="polite">
        {groups
          ? groupSentence(groups, window)
          : read.refusal
            ? "The count was refused, so nothing was read."
            : read.error && !read.loading
              ? "The lines could not be counted."
              : `Counting the lines ${stageWords(stage)}…`}
      </p>

      {read.refusal ? (
        <QueryRefused
          refusal={read.refusal}
          narrowHref={narrowHref(read.refusal.rangeSeconds, read.to, pathname, params)}
          buttonClass="cn-button"
        />
      ) : (
        read.error && (
          <p className="cn-error" role="alert">
            Could not count: {read.error}
          </p>
        )
      )}

      {groups && (
        <section className="cn-card ex-groups-card" aria-labelledby="ex-groups">
          <header>
            <h2 id="ex-groups">{capitalised(stageWords(stage))}</h2>
            <HelpTip label="Groups">
              The lines the query finds, counted by what follows its |: by a service, an environment, a host, a level,
              or a property such as Tenant, and, with a measure such as p95 of Elapsed, that property&apos;s figure in
              each group. The chart shows the groups over the range; point at a bar, or Tab to the chart and use the
              arrows, for each group&apos;s value. Click a bar for that slice of the range, or a group for its lines.
              Service, environment, level, host, and the properties Veyra indexes are counted as lines arrive, over any
              range; any other property is read from the lines, over a day at most.
            </HelpTip>
            <span className="cn-meta">
              {simple
                ? `${formatCount(groups.total)} lines`
                : `${formatCount(groups.total)} lines · ${
                    groups.source === "counts" ? "from the counts" : "read from the lines"
                  }`}
            </span>
          </header>
          {groups.total === 0 ? (
            <p className="cn-empty" data-panel-empty>
              No line matches this query in the range.
            </p>
          ) : (
            <>
              <div className="ex-groups-chart">
                <TimeChart
                  title={`Lines ${stageWords(stage)}`}
                  kind={stage.measure ? "lines" : "bars"}
                  series={chartSeries(groups, simple ? shortList : groups.groups.length, linesOf)}
                  format={stage.measure ? formatMeasure : formatCount}
                  height={180}
                  tallest={240}
                  moment={slice}
                />
              </div>
              {simple ? (
                <ShortList groups={groups} linesOf={linesOf} />
              ) : (
                <GroupTable groups={groups} stage={stage} linesOf={linesOf} />
              )}
            </>
          )}
          <GroupsFoot simple={simple} groups={groups} query={filters.query} />
        </section>
      )}
    </section>
  );
}

/**
 * The sentence above the groups: the largest group and its share, or the measure over every line.
 *
 * @param groups - The grouping.
 * @param window - The range in words.
 * @returns The sentence.
 */
export function groupSentence(groups: LogGroups, window: string): string {
  const top = groups.groups[0];
  const measure = groups.stage.measure;

  if (!top || groups.total === 0) {
    return `No line matches this query ${window}.`;
  }

  if (groups.stage.groupBy.length === 0) {
    return measure && top.measure
      ? `The ${measureWords(measure)} is ${formatMeasure(top.measure[measure.kind])} over ${formatCount(
          top.records,
        )} lines ${window}.`
      : `${formatCount(top.records)} lines ${window}.`;
  }

  const most = `${groupLabel(top.values)} has the most lines, ${formatCount(top.records)} of ${formatCount(groups.total)}`;

  return measure && top.measure
    ? `${most}, with a ${measureWords(measure)} of ${formatMeasure(top.measure[measure.kind])}, ${window}.`
    : `${most}, ${window}.`;
}

/** The chart's series: the groups shown, each leading to its lines, and for a count the rest stacked on top. */
function chartSeries(groups: LogGroups, shown: number, linesOf: (group: LogGroup) => string | null): TimeSeries[] {
  const measure = groups.stage.measure;
  const listed = groups.groups.slice(0, shown);
  const series: TimeSeries[] = listed.map((group, index) => {
    const href = linesOf(group);

    return {
      name: groupLabel(group.values),
      color: palette[index % palette.length] ?? "var(--accent)",
      points: groups.buckets.map((bucket) => ({
        at: bucket.start,
        value: measure ? (bucket.measures?.[index] ?? null) : (bucket.records[index] ?? 0),
      })),
      latest: measure ? (group.measure?.[measure.kind] ?? null) : group.records,
      lead: href ? { href, says: "Click to show this group's lines" } : null,
    };
  });

  // A measure is not added up, so the rest has no line of its own; a count stacks it on top.
  if (!measure && (groups.rest || groups.groups.length > shown)) {
    const hidden = groups.groups.slice(shown);

    series.push({
      name: "The rest",
      color: restColor,
      points: groups.buckets.map((bucket) => ({
        at: bucket.start,
        value: bucket.rest + bucket.records.slice(shown).reduce((sum, value) => sum + value, 0),
      })),
      latest: (groups.rest?.records ?? 0) + hidden.reduce((sum, group) => sum + group.records, 0),
    });
  }

  return series;
}

/** Simple's short list: the four largest groups as bars, each opening its lines. */
function ShortList({ groups, linesOf }: { groups: LogGroups; linesOf(group: LogGroup): string | null }) {
  const measure = groups.stage.measure;
  const listed = groups.groups.slice(0, shortList);
  const items: RankedItem[] = listed.map((group, index) => ({
    key: String(index),
    label: groupLabel(group.values),
    detail:
      measure && group.measure ? `${measureWords(measure)}: ${formatMeasure(group.measure[measure.kind])}` : undefined,
    value: group.records,
  }));

  return (
    <RankedBars
      title={`The largest groups ${stageWords(groups.stage)}`}
      items={items}
      format={formatCount}
      max={groups.total}
      bar={(item) => {
        const group = listed[Number(item.key)];
        const href = group ? linesOf(group) : null;

        return href ? { href, says: "Click to show this group's lines" } : null;
      }}
    />
  );
}

/** Props for {@link GroupTable}. */
interface GroupTableProps {
  /** The grouping. */
  groups: LogGroups;
  /** Its stage. */
  stage: LogQueryStage;
  /** The address of a group's lines. */
  linesOf(group: LogGroup): string | null;
}

/** Advanced's table: every group the server sent, in its order, with its share and its measure's figures. */
function GroupTable({ groups, stage, linesOf }: GroupTableProps) {
  const measure = stage.measure;
  const figures = measure ? (["count", "avg", "p50", "p95", "max"] as const) : [];
  const measured = measure?.field.name ?? "";
  const fieldCount = Math.max(stage.groupBy.length, 1);

  return (
    <div className="cn-table-scroll">
      <table className="cn-table ex-groups-table">
        <thead>
          <tr>
            {stage.groupBy.length === 0 ? (
              <th scope="col">Lines</th>
            ) : (
              stage.groupBy.map((field) => (
                <th key={field.start} scope="col">
                  {field.name}
                </th>
              ))
            )}
            <th scope="col" className="num">
              Lines ↓
            </th>
            <th scope="col" className="num">
              Share
            </th>
            {figures.map((figure) => (
              <th key={figure} scope="col" className="num">
                {figure === "count" ? `With ${measured}` : `${figure} of ${measured}`}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {groups.groups.map((group, index) => {
            const href = linesOf(group);
            const label =
              group.values.length === 0 ? ["Every line"] : group.values.map((value) => value ?? "No environment");

            return (
              <tr key={index}>
                {label.map((value, at) => (
                  <td key={at}>
                    {at === 0 && href ? (
                      <Link to={href} className="ex-groups-name">
                        <Swatch index={index} />
                        {value}
                      </Link>
                    ) : at === 0 ? (
                      <span className="ex-groups-name">
                        <Swatch index={index} />
                        {value}
                      </span>
                    ) : (
                      value
                    )}
                  </td>
                ))}
                <td className="num">{formatCount(group.records)}</td>
                <td className="num">{share(group.records, groups.total)}</td>
                {figures.map((figure) => (
                  <td key={figure} className="num">
                    {group.measure ? formatMeasure(group.measure[figure]) : "—"}
                  </td>
                ))}
              </tr>
            );
          })}
          {groups.rest && (
            <tr className="ex-groups-rest">
              <td colSpan={fieldCount}>The rest</td>
              <td className="num">{formatCount(groups.rest.records)}</td>
              <td className="num">{share(groups.rest.records, groups.total)}</td>
              {figures.map((figure) => (
                <td key={figure} className="num">
                  {groups.rest?.measure ? formatMeasure(groups.rest.measure[figure]) : "—"}
                </td>
              ))}
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

/** The card's foot: in Simple, where the rest is; in Advanced, what the counts kept and the pin to the Overview. */
function GroupsFoot({ simple, groups, query }: { simple: boolean; groups: LogGroups; query: string }) {
  const [, setMode] = useViewMode();
  const kept = useKeptSimple();

  if (simple) {
    return kept || groups.groups.length <= shortList ? null : (
      <footer>
        <span>Every group, the rest, and their figures are in Advanced.</span>
        <button type="button" className="link-button" onClick={() => setMode("advanced")}>
          Every group →
        </button>
      </footer>
    );
  }

  return (
    <footer>
      <span>
        {groups.moreValues
          ? "A property had more than 1,000 values in an hour; the lines of the others are in the rest."
          : groups.rest
            ? "The 20 largest groups; the others are summed as the rest."
            : "Every group of the range."}
      </span>
      <PinToOverview query={query} />
    </footer>
  );
}

/**
 * Pins the grouping to the person's Overview as a tile (ADR 0046) that reads it with the board's range. The tile keeps
 * the query; the board holds it once per query.
 */
function PinToOverview({ query }: { query: string }) {
  const { state, pin } = usePinGrouping(query);

  return (
    <span className="ex-groups-pin">
      {state === "pinned" || state === "already" ? (
        <Link to="/">{state === "pinned" ? "Pinned to your Overview →" : "On your Overview already →"}</Link>
      ) : (
        <button type="button" className="link-button" onClick={() => void pin()} disabled={state === "pinning"}>
          {state === "pinning" ? "Pinning…" : "Pin to Overview"}
        </button>
      )}
      {state === "full" && <span role="alert">Your Overview is full; remove a tile on Customize first.</span>}
      {state === "failed" && <span role="alert">Could not pin it; try again.</span>}
    </span>
  );
}

/** A group's colour beside its name, as the chart draws it. */
function Swatch({ index }: { index: number }) {
  return (
    <span className="ex-groups-swatch" style={{ background: palette[index % palette.length] }} aria-hidden="true" />
  );
}

/** A part of a whole as a percentage. */
function share(part: number, whole: number): string {
  return whole > 0 ? `${((part / whole) * 100).toFixed(part / whole < 0.1 ? 1 : 0)}%` : "—";
}

/** Words with a capital first letter, for a heading. */
function capitalised(words: string): string {
  return words.charAt(0).toUpperCase() + words.slice(1);
}
