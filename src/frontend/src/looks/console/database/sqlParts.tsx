import type { ReactNode } from "react";
import { Link } from "react-router";

import type { ChartLine, ChartPoint } from "../../../api/types";
import { FigureTag } from "../../../assistant";
import { MiniLine } from "../../../resources/MiniLine";
import { changeTone, changeWords } from "../../../resources/resourceFormat";
import { HelpTip } from "../../../ui/HelpTip";
import type { TimeSeries } from "../../../ui/instruments";
import { ConsoleIcon, type ConsoleIconName } from "../ConsoleIcon";

/*
 * The small parts the Console SQL Server tabs share (VEY-75): a figure with its line and change, and series for the
 * time chart. They only draw what the server worked out (ADR 0025).
 */

/** Props for {@link SqlFigure}. */
export interface SqlFigureProps {
  /** Its name. */
  label: string;
  /** The value, formatted. */
  value: ReactNode;
  /** The line under it: the change, or a fact. */
  detail?: ReactNode;
  /** The value over the range. */
  line?: (number | null)[];
  /** An amber (warning) or red (critical) frame. */
  tone?: "warn" | "bad";
  /** What it shows, for its question mark. */
  help: string;
  /**
   * The address of the area or part the figure sums up (ADR 0058: a figure opens its instrument or area); the whole
   * tile is then a link. It wins over `onOpen`.
   */
  href?: string;
  /** Opens a part on the same screen, when the figure has one; the whole tile is then a button (VEY-82). */
  onOpen?: () => void;
  /** Whether only the Advanced view shows it (VEY-88). */
  advanced?: boolean;
  /** Its picture before its name, as the reference mockup draws the tiles (VEY-88). */
  icon?: ConsoleIconName;
  /** Its figure in the page's Assistant entry, which tags and outlines it (ADR 0070). */
  assistant?: string;
}

/**
 * One figure of a tab's strip: its name and question mark, the value, a line of detail, and a small line. A figure
 * with a tab behind it opens that tab from anywhere on the tile.
 */
export function SqlFigure({
  label,
  value,
  detail,
  line,
  tone,
  help,
  href,
  onOpen,
  advanced = false,
  icon,
  assistant,
}: SqlFigureProps) {
  let name: ReactNode = label;

  // A link when the figure opens another area or part by address, so Back returns here and a new tab works.
  if (href) {
    name = (
      <Link className="cn-figure-link" to={href}>
        {label}
      </Link>
    );
  } else if (onOpen) {
    name = (
      <button type="button" className="cn-figure-link" onClick={onOpen}>
        {label}
      </button>
    );
  }

  return (
    <div
      className={["cn-figure", "sq-figure", tone, advanced ? "advanced-only" : ""].filter(Boolean).join(" ")}
      data-figure
      data-assistant-figure={assistant}
    >
      <div className="cn-figure-name">
        {assistant && <FigureTag figure={assistant} />}
        {icon && <ConsoleIcon name={icon} size={15} className="sq-figure-icon" />}
        {name}
        <HelpTip label={label}>{help}</HelpTip>
      </div>
      <div className="cn-figure-value">{value}</div>
      {detail && <div className="cn-figure-detail">{detail}</div>}
      {line && line.length > 1 && (
        <MiniLine values={line} tone={tone === "bad" || tone === "warn" ? "bad" : "ok"} className="sq-figure-line" />
      )}
    </div>
  );
}

/**
 * The change against the period before, in words and in its tone.
 *
 * @param change - The change, or null.
 * @param upIsBad - Whether a rise is bad.
 * @param points - Whether it is a ratio, worded in percentage points.
 * @returns The words in a span with the tone's class.
 */
export function Change({
  change,
  upIsBad,
  points = false,
  short = false,
}: {
  change: number | null;
  upIsBad: boolean;
  points?: boolean;
  short?: boolean;
}) {
  const tone = changeTone(change, upIsBad);
  const words = changeWords(change, points);

  // A figure has room for the change alone; its strip says what it is compared with.
  return <span className={`sq-change ${tone}`}>{short ? words.replace(/ vs the period before$/, "") : words}</span>;
}

// The product as people name it lives with the integrations, whose probes name it too (ADR 0028).
export { productName } from "../../../integrations/integrationWords";

/**
 * A line for {@link LineChart} from values spread evenly over a window.
 *
 * @param label - Its name in the legend.
 * @param values - The values, oldest first.
 * @param from - The start of the window, as an ISO instant.
 * @param to - Its end.
 * @param starts - The start of each value's step, when the server gave them.
 * @returns The line.
 */
export function lineOver(
  label: string,
  values: (number | null)[],
  from: string,
  to: string,
  starts?: string[],
): ChartLine {
  const begin = Date.parse(from);
  const step = values.length > 1 ? (Date.parse(to) - begin) / values.length : 0;
  const points: ChartPoint[] = values.map((value, index) => ({
    at: starts?.[index] ?? new Date(begin + step * index).toISOString(),
    value,
  }));

  return { label, latest: values.filter((value) => value !== null).at(-1) ?? null, points };
}

/**
 * A length of time in the largest units that matter: `6 h 12 min`, `42 min`, `56 s`.
 *
 * @param seconds - The seconds, or null.
 * @returns The words, or a dash.
 */
export function timeWords(seconds: number | null): string {
  if (seconds === null) {
    return "—";
  }

  if (seconds < 60) {
    return `${Math.round(seconds)} s`;
  }

  if (seconds < 3600) {
    return `${Math.round(seconds / 60)} min`;
  }

  if (seconds < 86_400) {
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.round((seconds % 3600) / 60);

    return minutes > 0 ? `${hours} h ${minutes} min` : `${hours} h`;
  }

  const days = Math.floor(seconds / 86_400);
  const hours = Math.round((seconds % 86_400) / 3600);

  return hours > 0 ? `${days} d ${hours} h` : `${days} d`;
}

/**
 * How long a step took, as precise as it matters: `240 ms`, `1.8 s`, `74.2 s`, `3 min`.
 *
 * @param milliseconds - The time, or null.
 * @returns The words, or a dash.
 */
export function stepWords(milliseconds: number | null): string {
  if (milliseconds === null) {
    return "—";
  }

  if (milliseconds < 1000) {
    return `${Math.round(milliseconds)} ms`;
  }

  if (milliseconds < 100_000) {
    return `${(milliseconds / 1000).toFixed(1)} s`;
  }

  return timeWords(milliseconds / 1000);
}

/**
 * A wait as SQL Server shows it, `00:42:19`.
 *
 * @param seconds - The seconds, or null.
 * @returns The clock, or a dash.
 */
export function waitClock(seconds: number | null): string {
  if (seconds === null) {
    return "—";
  }

  const whole = Math.round(seconds);
  const pad = (value: number) => String(value).padStart(2, "0");

  return `${pad(Math.floor(whole / 3600))}:${pad(Math.floor((whole % 3600) / 60))}:${pad(whole % 60)}`;
}

/**
 * A series for the time chart from values spread evenly over a window, as the overview read sends its lines.
 *
 * @param name - Its name in the legend and the readout.
 * @param color - Its colour, a CSS value.
 * @param values - The values, oldest first.
 * @param over - The window the values cover, and the start of each value's step when the server gave them.
 * @param filled - Whether it is filled below the line.
 * @returns The series.
 */
export function seriesOver(
  name: string,
  color: string,
  values: (number | null)[],
  over: { from: string; to: string; starts?: string[] },
  filled = false,
): TimeSeries {
  const line = lineOver(name, values, over.from, over.to, over.starts);

  return { name, color, points: line.points, latest: line.latest, filled };
}

/**
 * Growth of an amount, with its sign: `+12.4 GB`, `−1.1 GB`, `0 B`.
 *
 * @param bytes - The growth, or null.
 * @param format - Formats an amount.
 * @returns The words, or a dash.
 */
export function growthWords(bytes: number | null, format: (bytes: number) => string): string {
  if (bytes === null) {
    return "—";
  }

  return bytes > 0 ? `+${format(bytes)}` : bytes < 0 ? `−${format(-bytes)}` : format(0);
}

/** Props for {@link CardTitle}. */
interface CardTitleProps {
  /** The heading's ID, which names the card. */
  id: string;
  /** Its picture. */
  icon: ConsoleIconName;
  /** Its name. */
  title: string;
  /** A few words on what it holds, after a dash. */
  subtitle: string;
}

/**
 * A card's title as the reference mockup draws it (VEY-88): a picture in a small tile, the name, and a few words on what
 * the card holds, such as "Backups – History & status".
 */
export function CardTitle({ id, icon, title, subtitle }: CardTitleProps) {
  return (
    <>
      <span className="sq-card-icon" aria-hidden="true">
        <ConsoleIcon name={icon} size={15} />
      </span>
      <h2 id={id}>
        {title}
        <span className="sq-card-sub"> – {subtitle}</span>
      </h2>
    </>
  );
}

/** Props for {@link CardGo}. */
interface CardGoProps {
  /** What it opens, for its name. */
  name: string;
  /** The address of the card's own area, keeping the range. */
  to: string;
}

/** The chevron at the right of a card's head, which opens the card's own area (VEY-88). */
export function CardGo({ name, to }: CardGoProps) {
  return (
    <Link className="sq-card-go" aria-label={`Open ${name}`} to={to}>
      <ConsoleIcon name="forward" size={15} />
    </Link>
  );
}
