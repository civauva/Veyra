import type { CSSProperties, MouseEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";

import type { AdviceRow } from "../api/types";
import { formatShare } from "../metrics/metricFormat";
import { thingAddress } from "../things/thingId";
import { carryTime } from "../time/carryTime";
import { CommandBlock } from "../ui/CommandBlock";
import { HelpTip } from "../ui/HelpTip";
import { openWords, shortThingName, sinceWords, sourceHelp, sourceName } from "./adviceWords";

/** Props for {@link AdviceRows}. */
export interface AdviceRowsProps {
  /** What the list is, for screen readers, such as "Recommendations". */
  label: string;
  /** The rows, in the server's order; the browser never re-sorts or hides them. */
  rows: AdviceRow[];
  /** Whether each row names its thing, which a thing's own Advice area leaves out. */
  showThing: boolean;
  /** The current instant, for "since". */
  now: Date;
}

/**
 * The rows of the Advice list (ADR 0067), on the screen and in a thing's Advice area: each says what to improve, on
 * which thing and part, from which source, and how to fix it, in blue for advice and amber for what needs care.
 * Advanced adds why it matters, the script to copy, its impact, since when, and the source's question mark. A row
 * opens its source, keeping the time range: a click anywhere on it that is not a link or a control opens it, and its
 * title is the link the keyboard reaches.
 *
 * @param props - The rows, how to name them, and whether each names its thing.
 * @returns The list.
 */
export function AdviceRows({ label, rows, showThing, now }: AdviceRowsProps) {
  const [params] = useSearchParams();
  const navigate = useNavigate();

  function opened(event: MouseEvent<HTMLLIElement>, href: string) {
    const target = event.target as HTMLElement;

    // A link or a control is the reader's own click, and a script is there to select and copy.
    if (target.closest("a, button, input, select, textarea, pre, [role=button], [role=dialog]")) {
      return;
    }

    if (window.getSelection()?.toString()) {
      return;
    }

    void navigate(href);
  }

  return (
    <ul className="adv-rows" aria-label={label}>
      {rows.map((row) => {
        const href = carryTime(row.link, params);
        const tone = row.severity === "Warning" ? "warn" : "advice";
        const thing = { kind: row.kind, environment: row.environment, name: row.name };

        return (
          <li key={row.id} className={`adv-row ${tone}`} onClick={(event) => opened(event, href)}>
            <i className="adv-dot" aria-hidden="true" />
            <div className="adv-row-body">
              <div className="adv-row-head">
                <Link className="adv-title" to={href}>
                  {row.title}
                </Link>
                {row.severity === "Warning" && <span className="adv-pill warn">Needs care</span>}
                <span className="adv-since advanced-only">
                  {sinceWords(row.since, now)}
                  {row.cameBackAt && <span className="adv-back"> · back {sinceWords(row.cameBackAt, now)}</span>}
                </span>
              </div>
              <p className="adv-where">
                {showThing && (
                  <Link className="adv-thing" to={carryTime(thingAddress(thing, "advice"), params)}>
                    {shortThingName(row.kind, row.name)}
                  </Link>
                )}
                {row.part && <span className="adv-part">{row.part}</span>}
                <span className="adv-source">
                  {sourceName(row.source)}
                  <span className="adv-help advanced-only">
                    <HelpTip label={sourceName(row.source)}>{sourceHelp(row.source)}</HelpTip>
                  </span>
                </span>
                {row.impact !== null && (
                  <span className="adv-impact">
                    <i
                      className="adv-meter"
                      aria-hidden="true"
                      style={
                        { "--share": `${Math.round(Math.min(1, Math.max(0, row.impact)) * 100)}%` } as CSSProperties
                      }
                    />
                    {formatShare(row.impact)} impact
                  </span>
                )}
              </p>
              <p className="adv-why advanced-only">{row.why}</p>
              <p className="adv-fix">
                <b>How to fix:</b> {row.fix}
              </p>
              {row.script && (
                <div className="adv-script advanced-only">
                  <CommandBlock label={`The script for ${row.title}`} text={row.script} />
                </div>
              )}
            </div>
            <span className="adv-open" aria-hidden="true">
              {openWords(row)} ›
            </span>
          </li>
        );
      })}
    </ul>
  );
}
