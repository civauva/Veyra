import { useId, useRef, useState, type PointerEvent } from "react";

import { momentOf } from "./format";
import { Mark, type Lead } from "./marks";
import { Readout } from "./Readout";
import { useBoxSize } from "./size";
import "./instruments.css";

/** One value of a spark; null where nothing is known, drawn as a gap. */
export interface SparkPoint {
  /** The moment's start, as an ISO instant; left out where the values only come in equal steps. */
  at?: string;
  /** The value, or null. */
  value: number | null;
}

/** Props for {@link Spark}. */
export interface SparkProps {
  /** What the spark shows, as "CPU of web-1"; it names the drawing and heads the readout. */
  title: string;
  /** The values across the window, oldest first, in equal steps. */
  points: SparkPoint[];
  /** Formats values for the name and the readout. */
  format: (value: number) => string;
  /** Its colour, a CSS value; the accent when left out. */
  color?: string;
  /** The top of the scale; a little above the highest value when left out. */
  max?: number;
  /** Filled below the line. */
  filled?: boolean;
  /**
   * The height in pixels where its box has none, 40 when left out. A spark takes the width and the height of its box,
   * which the class of the screen that places it sets, as a tile's foot.
   */
  height?: number;
  /**
   * Where the spark leads, as the service of its row. Left out or null where the row or the card around it is the
   * link: the spark is then a drawing inside that mark, never a second one.
   */
  lead?: Lead | null;
  /** More classes, for the screen that places it. */
  className?: string;
}

/**
 * A small line in a row, a card, or a tile (ADR 0058): the shape of a figure over the window, without axes. It is part
 * of the mark around it, so it never leads anywhere by itself unless it is given a lead, and then the whole spark is one
 * link. Its name says its latest and highest values, which is what the keyboard reaches; the pointer reads each value.
 */
export function Spark({
  title,
  points,
  format,
  color = "var(--accent)",
  max,
  filled = false,
  height: fallback = 40,
  lead = null,
  className,
}: SparkProps) {
  const box = useRef<HTMLDivElement>(null);
  const size = useBoxSize(box);
  const width = size.width;
  const height = size.height > 0 ? size.height : fallback;
  const gradient = useId();
  const [active, setActive] = useState<number | null>(null);
  const known = points.flatMap((point) => (point.value === null ? [] : [point.value]));
  const classes = ["ins-spark", className].filter(Boolean).join(" ");

  if (points.length < 2 || known.length < 2) {
    return (
      <span
        className={`${classes} ins-spark-none`}
        data-instrument="spark"
        role="img"
        aria-label={`${title}: no line yet`}
      >
        —
      </span>
    );
  }

  const highest = Math.max(...known);
  const top = max ?? (highest > 0 ? highest * 1.15 : 1);
  const latest = known.at(-1) as number;
  const name = `${title}: latest ${format(latest)}, highest ${format(highest)}`;
  const x = (index: number) => (index / (points.length - 1)) * width;
  const y = (value: number) => height - 2 - (Math.min(value, top) / top) * (height - 4);
  const { line, fill } = pathsOf(points, x, y, height);
  const shown = active === null ? null : points[active];

  /** The point nearest the pointer. */
  function moved(event: PointerEvent<HTMLDivElement>) {
    const place = event.currentTarget.getBoundingClientRect();
    const share = (event.clientX - place.left) / Math.max(1, place.width);

    setActive(Math.min(points.length - 1, Math.max(0, Math.round(share * (points.length - 1)))));
  }

  const drawing = (
    <svg
      width={width}
      height={height}
      role={lead ? undefined : "img"}
      aria-label={lead ? undefined : name}
      aria-hidden={lead ? "true" : undefined}
      style={{ color }}
    >
      <defs>
        <linearGradient id={gradient} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="currentColor" stopOpacity="0.28" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      {filled && <path className="ins-spark-fill" d={fill} fill={`url(#${gradient})`} />}
      <path d={line} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      {shown && shown.value !== null && active !== null && (
        <circle cx={x(active)} cy={y(shown.value)} r={2.5} fill="currentColor" />
      )}
    </svg>
  );

  return (
    <div
      ref={box}
      className={classes}
      data-instrument="spark"
      onPointerMove={moved}
      onPointerLeave={() => setActive(null)}
      // Leaving the mark by the keyboard hides its value, as the pointer leaving does.
      onBlur={() => setActive(null)}
    >
      {lead ? (
        <Mark
          kind="spark"
          lead={lead}
          label={name}
          className="ins-spark-mark"
          onShow={(how) => {
            if (how === "focus") {
              setActive(points.length - 1);
            }
          }}
        >
          {drawing}
        </Mark>
      ) : (
        drawing
      )}
      {shown && active !== null && (
        <Readout
          title={shown.at ? momentOf(shown.at, points[0]?.at ?? shown.at, points.at(-1)?.at ?? shown.at) : title}
          lines={[{ name: title, value: shown.value === null ? "no data" : format(shown.value), color }]}
          says={lead?.says}
          x={x(active)}
          width={width}
        />
      )}
    </div>
  );
}

/**
 * The line through the points that arrived, broken at gaps, and the fill under it. The fill closes under the first and
 * the last point that arrived, so a series that started late does not rise from the left edge.
 */
function pathsOf(
  points: SparkPoint[],
  x: (index: number) => number,
  y: (value: number) => number,
  height: number,
): { line: string; fill: string } {
  let line = "";
  let drawing = false;
  let first: string | null = null;
  let last = "0";

  points.forEach((point, index) => {
    if (point.value === null) {
      drawing = false;

      return;
    }

    const across = x(index).toFixed(1);

    line += `${drawing ? "L" : "M"}${across} ${y(point.value).toFixed(1)} `;
    drawing = true;
    first ??= across;
    last = across;
  });

  return { line: line.trim(), fill: `${line.trim()} L${last} ${height} L${first ?? "0"} ${height} Z` };
}
