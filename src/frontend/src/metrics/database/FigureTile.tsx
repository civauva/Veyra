import { Link } from "react-router";

import type { ChartLine } from "../../api/types";
import { isLeadTo, type Lead } from "../../ui/instruments";
import { Sparkline } from "../Sparkline";
import { TileName } from "./helpNames";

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
  /** The number over the range, drawn small under it. */
  line: ChartLine;
  /** Whether the number needs a look, drawn amber. */
  warn?: boolean;
  /**
   * Where the figure leads (ADR 0058: a figure opens the instrument or area it sums up): an area's address, or an
   * action that scrolls to a chart on the screen and pulses it, with what it opens in a few words, as "See them on
   * Blocking", shown under the line. Null for a figure with nothing behind it.
   */
  lead: Lead | null;
}

/**
 * One figure of a database server with its line under it, and a question mark that explains it. A tile that leads
 * somewhere lays a link or a button over itself, under its name's row, since neither can hold the question mark's, and
 * says where it leads (VEY-62).
 */
export function FigureTile({ label, help, value, unit, line, warn = false, lead }: FigureTileProps) {
  const className = ["database-tile", warn ? "warn" : null, lead ? "opens" : null].filter(Boolean).join(" ");
  const name = `${label}: ${value}. ${lead?.says ?? ""}`;
  const arrow = (
    <span className="live-tile-go" aria-hidden="true">
      ›
    </span>
  );

  return (
    <div className={className}>
      <TileName name={label} help={help} />
      <b>
        {value}
        {unit && <small> {unit}</small>}
      </b>
      <Sparkline line={line} color={warn ? "var(--warning-fg)" : "var(--accent)"} />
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
