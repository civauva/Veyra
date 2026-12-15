import { Link } from "react-router";

import type { ChartLine } from "../../api/types";
import { FigureTag } from "../../assistant";
import { isLeadTo, type Lead } from "../../ui/instruments";
import { Sparkline } from "../Sparkline";
import { TileName } from "./helpNames";
import "./live.css";
import "./screen.css";

/** Props for {@link FigureTile}. */
export interface FigureTileProps {
  /** What the number is. */
  label: string;
  /** What the number means, behind the question mark beside its name (VEY-60). */
  help: string;
  /** The number now, formatted. */
  value: string;
  /** The unit after it. */
  unit?: string;
  /** The number over the range, drawn small under it; left out for a figure that has none, such as a route's. */
  line?: ChartLine;
  /** Whether the number needs a look, drawn amber. */
  warn?: boolean;
  /** Whether the number is bad, drawn red; it wins over `warn`. */
  bad?: boolean;
  /** A fact beside the number, such as the typical value beside the slow one. */
  note?: string;
  /** Formats the line's values under the pointer; up to two decimals when left out. */
  format?: (value: number) => string;
  /**
   * Where the figure leads (ADR 0058: a figure opens the instrument or area it sums up): an area's address, or an
   * action that scrolls to a chart on the screen and pulses it, with what it opens in a few words, as "See them on
   * Blocking", shown under the line. Null for a figure with nothing behind it.
   */
  lead: Lead | null;
  /** Its figure in the page's Assistant entry, which tags and outlines it (ADR 0070). */
  assistant?: string;
}

/**
 * One figure of a thing with its line under it, and a question mark that explains it: a database server's, and since
 * VEY-201 a service's and a route's too, so every thing's key figures look alike. A tile that leads
 * somewhere lays a link or a button over itself, under its name's row, since neither can hold the question mark's, and
 * says where it leads (VEY-62).
 */
export function FigureTile({
  label,
  help,
  value,
  unit,
  line,
  warn = false,
  bad = false,
  note,
  format,
  lead,
  assistant,
}: FigureTileProps) {
  const tone = bad ? "bad" : warn ? "warn" : null;
  const className = ["database-tile", tone, lead ? "opens" : null].filter(Boolean).join(" ");
  const name = `${label}: ${value}. ${lead?.says ?? ""}`;
  const arrow = (
    <span className="live-tile-go" aria-hidden="true">
      ›
    </span>
  );

  return (
    <div className={className} data-figure data-assistant-figure={assistant}>
      {assistant && <FigureTag figure={assistant} />}
      <TileName name={label} help={help} />
      <b>
        {value}
        {unit && <small> {unit}</small>}
      </b>
      {note && <small className="database-tile-note">{note}</small>}
      {line && (
        <Sparkline
          line={line}
          color={bad ? "var(--error-fg)" : warn ? "var(--warning-fg)" : "var(--accent)"}
          format={format}
        />
      )}
      {lead && (
        <span className="db-tile-where" aria-hidden="true">
          {lead.says} ›
        </span>
      )}
      {lead &&
        (isLeadTo(lead) ? (
          <Link className="live-tile-open" to={lead.href} aria-label={name}>
            {arrow}
          </Link>
        ) : (
          <button type="button" className="live-tile-open" onClick={lead.onOpen} aria-label={name}>
            {arrow}
          </button>
        ))}
    </div>
  );
}
