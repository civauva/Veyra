import { Fragment } from "react";
import { Link } from "react-router";

import type { ExploreSignal, ExploreSignalUse } from "../../../api/types";
import { signalNames, switchTab } from "../../../explore/exploreAddress";
import { countWords } from "../../../explore/sentences";
import { formatCount } from "../../../logs/format";
import type { TabCount } from "../../../explore/useExploreCounts";

/** Props for {@link ExploreTabs}. */
export interface ExploreTabsProps {
  /** The tabs the person's teams open, in order. */
  shown: readonly ExploreSignal[];
  /** The open tab. */
  open: ExploreSignal;
  /** How each signal reads the query; null while the server parses it, or when it did not parse. */
  signals: Record<ExploreSignal, ExploreSignalUse> | null;
  /** Each tab's count: a number, still counting, or none. */
  counts: Partial<Record<ExploreSignal, TabCount>>;
  /** The address's parameters, whose query and time range every tab keeps. */
  params: URLSearchParams;
}

/**
 * Explore's tabs (ADR 0058): Logs, Traces, and Metrics, each with how many the query matches in the window. A tab that
 * cannot use a term of the query is greyed, and its reason shows on it and on the tab when opened; a screen reader reads
 * the reason with the tab. A count that stopped at its bound says so. Every tab keeps the query and the time range.
 *
 * @param props - The tabs, the open one, how each reads the query, their counts, and the address.
 */
export function ExploreTabs({ shown, open, signals, counts, params }: ExploreTabsProps) {
  return (
    <nav className="cn-section-tabs ex-tabs" aria-label="Explore" data-assistant-part="tabs">
      {shown.map((signal) => {
        const use = signals?.[signal] ?? null;
        const refused = use !== null && !use.usable;
        const reason = refused ? use.refusals[0]?.reason : undefined;
        const count = counts[signal];
        const classes = ["cn-section-tab", "ex-tab", signal === open ? "on" : "", refused ? "off" : ""];
        // Why the tab is greyed, or where its count stopped: read with the tab, and shown on hover.
        const why =
          reason ??
          (count && count !== "counting" && count.more && count.bound !== null
            ? `Counted among the newest ${formatCount(count.bound)} of the range.`
            : undefined);
        const whyId = `ex-tab-why-${signal}`;

        // The description stands outside the link, so it is not read again as part of the tab's name.
        return (
          <Fragment key={signal}>
            {why && (
              <span id={whyId} className="visually-hidden">
                {why}
              </span>
            )}
            <Link
              to={switchTab(signal, params)}
              className={classes.filter(Boolean).join(" ")}
              aria-current={signal === open ? "page" : undefined}
              aria-describedby={why ? whyId : undefined}
              title={why}
            >
              {signalNames[signal]}
              {refused ? (
                <span className="ex-tab-count off">
                  <span className="visually-hidden">: </span>cannot use the query
                </span>
              ) : count === "counting" ? (
                <span className="ex-tab-count" aria-label="counting">
                  …
                </span>
              ) : count ? (
                <span className="ex-tab-count">
                  <span className="visually-hidden">: </span>
                  {countWords(count.count, count.more)}
                </span>
              ) : null}
            </Link>
          </Fragment>
        );
      })}
    </nav>
  );
}
