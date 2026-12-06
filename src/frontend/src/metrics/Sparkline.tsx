import type { ChartLine } from "../api/types";
import { Spark, type Lead } from "../ui/instruments";

/** Props for {@link Sparkline}. */
interface SparklineProps {
  /** The line. */
  line: ChartLine;
  /** The colour, a CSS value. */
  color: string;
  /** The top of the scale; the line's own highest value when left out. */
  max?: number;
  /** What the line shows, as "CPU of web-1"; the line's label when left out. */
  title?: string;
  /** Formats values for its name and the value under the pointer; up to two decimals when left out. */
  format?: (value: number) => string;
  /** Where the line leads, when the card around it is not one link already (ADR 0058). */
  lead?: Lead | null;
}

/** Up to two decimals, for a line whose unit the card names. */
const plain = (value: number) => value.toLocaleString("en-US", { maximumFractionDigits: 2 });

/**
 * A small line with a soft fill, stretched to the width of its card: a thin wrapper over the shared {@link Spark}
 * (ADR 0058), so it shows the value under the pointer. The card around it states the numbers and is the link.
 */
export function Sparkline({ line, color, max, title, format = plain, lead }: SparklineProps) {
  return (
    <Spark
      title={title ?? line.label}
      points={line.points}
      format={format}
      color={color}
      max={max}
      lead={lead}
      filled
      className="sparkline"
    />
  );
}
