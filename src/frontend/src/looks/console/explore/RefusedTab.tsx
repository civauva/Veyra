import type { ExploreRefusal, ExploreSignal } from "../../../api/types";
import { signalNames } from "../../../explore/exploreAddress";

/** Props for {@link RefusedTab}. */
export interface RefusedTabProps {
  /** The open tab. */
  signal: ExploreSignal;
  /** The query, whose refused terms are quoted from it. */
  query: string;
  /** The terms the tab cannot use, each with its reason and its place in the query. */
  refusals: ExploreRefusal[];
  /**
   * Takes a term out of the query, so the tab can read the rest.
   *
   * @param refusal - The term's place.
   */
  onRemove(refusal: ExploreRefusal): void;
}

/**
 * A tab that cannot use the query (ADR 0058): which terms, why, and a way to read the rest without them. It never
 * reads with the term left out silently, since its figures would then answer another question.
 *
 * @param props - The tab, the query, its refused terms, and how to take one out.
 */
export function RefusedTab({ signal, query, refusals, onRemove }: RefusedTabProps) {
  return (
    <section className="cn-card ex-refused" aria-label={`${signalNames[signal]} cannot use the query`}>
      <p className="ex-sentence">
        {signalNames[signal]} cannot use {refusals.length === 1 ? "a term" : `${refusals.length} terms`} of the query,
        so nothing is read here.
      </p>
      <ul>
        {refusals.map((refusal) => (
          <li key={`${refusal.start}-${refusal.end}`}>
            <code>{query.slice(refusal.start, refusal.end)}</code>
            <span>{refusal.reason}</span>
            <button type="button" className="cn-button" onClick={() => onRemove(refusal)}>
              Remove it
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
