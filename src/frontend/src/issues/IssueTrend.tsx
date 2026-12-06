import { exploreWith } from "../explore/exploreAddress";
import { formatCount } from "../logs/format";
import { Spark, TimeChart, type Lead, type TimePoint } from "../ui/instruments";
import "./issues.css";

/** Props for {@link IssueTrend}. */
export interface IssueTrendProps {
  /** Errors in equal parts of the window, oldest first. */
  points: number[];
  /** What the trend is of, for its name. */
  label: string;
  /**
   * The window the parts divide, as the issue was read. With it, as on an issue's page, the trend is a chart of bars,
   * each part a link to its errors; without it, as in a list, it is a small line inside the row.
   */
  window?: { from: string; to: string } | null;
  /** The log query of the issue's errors, which a part opens in Explore over its own window. */
  query?: string;
  /** Where the small line leads, as the issue of its row; left out where the row around it is the link. */
  lead?: Lead | null;
}

/**
 * An issue's errors over the window (VEY-98, ADR 0058): the server counts them per part of the window. On an issue's
 * page they are bars over time, and a part opens its errors in Explore; in a list they are a small line in the row.
 *
 * @param props - The counts, the label, and the window and query of an issue's page, or the lead of a row.
 * @returns The chart or the small line.
 */
export function IssueTrend({ points, label, window = null, query = "", lead = null }: IssueTrendProps) {
  if (window && points.length > 0) {
    const from = Date.parse(window.from);
    const step = (Date.parse(window.to) - from) / points.length;
    const parts: TimePoint[] = points.map((value, index) => ({
      at: new Date(from + index * step).toISOString(),
      value,
    }));

    return (
      <div className="issue-trend-chart">
        <TimeChart
          title={label}
          kind="bars"
          format={formatCount}
          height={140}
          // The legend says the errors of the whole window, as the parts add up to it.
          series={[
            {
              name: "Errors",
              color: "var(--error-fg)",
              latest: points.reduce((sum, value) => sum + value, 0),
              points: parts,
            },
          ]}
          moment={(moment) => ({
            href: exploreWith("logs", { q: query, from: moment.at, to: moment.until }),
            says: "Click to read the errors of this part",
          })}
        />
      </div>
    );
  }

  return (
    <Spark
      title={label}
      points={points.map((value) => ({ value }))}
      format={formatCount}
      color="var(--error-fg)"
      filled
      height={20}
      lead={lead}
      className="issue-trend"
    />
  );
}
