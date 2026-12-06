import { Spark, type Lead } from "../ui/instruments";

/** Props for {@link MiniLine}. */
interface MiniLineProps {
  /** The values across the window, in equal steps; null where nothing is known. */
  values: (number | null)[];
  /** Its colour: the accent, or red for a row in trouble. */
  tone: "ok" | "bad";
  /** A class of the screen that places it, such as a tile's foot; it sets the size. 120 by 22 pixels when left out. */
  className?: string;
  /** What the line shows, as "Requests of orders-api"; it names the line. "Values over the range" when left out. */
  title?: string;
  /** Formats values for its name and the value under the pointer; whole numbers when left out. */
  format?: (value: number) => string;
  /**
   * Where the line leads, as its row's service, when the row is not one link already (ADR 0058). Left out where the
   * tile or the row around it is the link.
   */
  lead?: Lead | null;
}

/** Whole numbers, as most small lines count something. */
const plain = (value: number) => Math.round(value).toLocaleString("en-US");

/**
 * A small line of a row's values across the window: a thin wrapper over the shared {@link Spark} (ADR 0058), so it
 * shows the value under the pointer and names its latest and highest values.
 */
export function MiniLine({
  values,
  tone,
  className,
  title = "Values over the range",
  format = plain,
  lead,
}: MiniLineProps) {
  if (values.length < 2 || values.filter((value) => value !== null).length < 2) {
    return <span className="rs-none">—</span>;
  }

  return (
    <Spark
      title={title}
      points={values.map((value) => ({ value }))}
      format={format}
      color={tone === "bad" ? "var(--error-fg)" : "var(--accent)"}
      lead={lead}
      className={["rs-line", tone, className ?? "rs-line-size"].join(" ")}
      height={22}
    />
  );
}
