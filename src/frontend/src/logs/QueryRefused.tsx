import { Link } from "react-router";

import type { LogQueryRefusal } from "../api/types";
import { HelpTip } from "../ui/HelpTip";
import { rangeWords } from "./queryRefusal";

/** Props for {@link QueryRefused}. */
export interface QueryRefusedProps {
  /** Why the server refused the query, and how to ask instead. */
  refusal: LogQueryRefusal;
  /**
   * The address of the same view over the longest range that would fit, ending where the query's ends; null when the
   * server named no such range. The button goes there as a new step, so Back widens the range again.
   */
  narrowHref: string | null;
  /** The look's class for a button, such as `cn-button` in Console or `button` elsewhere. */
  buttonClass: string;
}

/**
 * A log query the server refused instead of running it slowly (ADR 0060): what it would have done, the server's hints
 * on how to ask instead, and one button that narrows the range to the longest that fits.
 *
 * @param props - The refusal, where narrowing leads, and the look's button.
 */
export function QueryRefused({ refusal, narrowHref, buttonClass }: QueryRefusedProps) {
  return (
    <section className="query-refused" role="alert" aria-label="The query was refused">
      <p className="query-refused-title">
        <b>{refusal.title}</b>
        <HelpTip label="Refused query">
          Veyra answers every log query fast, so it refuses one that would test too many lines one by one, as NOT, !=, a
          comparison, or a wildcard on a property does over a long range. A shorter range, a service, or an indexed
          property makes the same question fast; an Admin indexes properties on Settings → Logs.
        </HelpTip>
      </p>
      {refusal.hints.length > 0 && (
        <ul className="query-refused-hints">
          {refusal.hints.map((hint) => (
            <li key={hint}>{hint}</li>
          ))}
        </ul>
      )}
      {narrowHref && refusal.rangeSeconds !== null && (
        <Link className={`${buttonClass} primary`} to={narrowHref}>
          Narrow to {rangeWords(refusal.rangeSeconds)}
        </Link>
      )}
    </section>
  );
}
