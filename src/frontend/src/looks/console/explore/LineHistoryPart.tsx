import { useCallback } from "react";
import { Link } from "react-router";

import type { LineCount, LineHistory } from "../../../api/types";
import { exploreWith } from "../../../explore/exploreAddress";
import { formatClock, formatCount } from "../../../logs/format";
import { shortDate } from "../../../time/zone";
import { CountSpark, type CountStep, type Lead } from "../../../ui/instruments";
import { LinePartHead } from "./LinePartHead";

const hourMs = 3_600_000;
const dayMs = 24 * hourMs;

/** Props for {@link LineHistoryPart}. */
export interface LineHistoryPartProps {
  /** How often lines like it came. */
  history: LineHistory;
  /** The service, which the caption names. */
  service: string;
  /** The line's ID, for the part's name. */
  id: number;
}

/** A count in words: `1 line`, `5 lines`. */
function lines(count: number): string {
  return `${formatCount(count)} ${count === 1 ? "line" : "lines"}`;
}

/**
 * How often the service wrote lines like an opened one (ADR 0062), as its mockup drew it. On the left, how many came in
 * the 24 hours up to it and a thin bar per hour, its own hour in red. On the right, when the first came and in which
 * version, and the last 14 days as dots on a line, the day they began a diamond with its version above. Both are
 * {@link CountSpark}s: each bar and dot opens those lines in Explore over its hour or day, and the pointer or the
 * keyboard on one reads its count.
 *
 * @param props - The history, the service, and the line's ID.
 */
export function LineHistoryPart({ history, service, id }: LineHistoryPartProps) {
  const total = history.hours.reduce((sum, hour) => sum + hour.count, 0);
  const own = history.hours.at(-1)?.count ?? 0;
  const hours = history.hours.map(stepOf);
  const days = history.days.map(stepOf);
  const firstDay = history.days[0]?.at ?? "";
  const lastDay = history.days.at(-1)?.at ?? "";
  // A first sighting on the oldest day read may be older still, so it says nothing of when they began.
  const began = history.firstSeen && history.firstSeen.slice(0, 10) > firstDay.slice(0, 10) ? history.firstSeen : null;
  const beganOn = began ? history.days.findIndex((day) => day.at.slice(0, 10) === began.slice(0, 10)) : -1;
  const titleId = `ex-line-seen-${id}`;
  const query = history.query;
  const hourLead = useCallback((step: CountStep): Lead => leadOf(query, step, hourMs), [query]);
  const dayLead = useCallback((step: CountStep): Lead => leadOf(query, step, dayMs), [query]);
  const firstHour = history.hours[0]?.at;

  return (
    <section className="ex-line-seen advanced-only" aria-labelledby={titleId}>
      <LinePartHead id={titleId} icon="clock" title="Seen before" note={`this message in ${service}`}>
        Lines of this service with the same fixed words as this one, whatever their IDs and numbers. The bars are the 24
        hours up to this line, its own hour in red; the dots are the last 14 days. Click one to open those lines.
      </LinePartHead>
      <div className="ex-seen-grid">
        <div className="ex-seen-left">
          <p className="ex-seen-total">
            <b>{formatCount(total)}</b>
            <span>in the 24 hours up to it · {formatCount(own)} of them in its hour</span>
          </p>
          <CountSpark
            title="Lines like it by hour"
            steps={hours}
            stepMs={hourMs}
            format={lines}
            marked={hours.length - 1}
            ends={[firstHour ? `${formatClock(firstHour)} ${shortDate(firstHour)}` : "", "its hour"]}
            step={hourLead}
          />
        </div>
        <div className="ex-seen-right">
          <p className="ex-seen-first">
            {began ? (
              <>
                First seen <b>{`${shortDate(began)}, ${formatClock(began)}`}</b>
                {history.firstVersion && (
                  <>
                    , in <b>{history.firstVersion}</b>
                  </>
                )}
                {history.version && history.version !== history.firstVersion && <> · this line is {history.version}</>}
              </>
            ) : (
              <>Seen since before {shortDate(firstDay)}</>
            )}
          </p>
          <CountSpark
            title="Lines like it by day"
            steps={days}
            stepMs={dayMs}
            shape="dots"
            format={lines}
            marked={days.length - 1}
            change={beganOn >= 0 && history.firstVersion ? { index: beganOn, label: history.firstVersion } : null}
            ends={[shortDate(firstDay), shortDate(lastDay)]}
            step={dayLead}
          />
          <Link
            className="ex-seen-open"
            to={exploreWith("logs", {
              q: history.query,
              from: firstDay,
              to: new Date(Date.parse(firstDay) + 14 * dayMs).toISOString(),
            })}
          >
            Open them in Explore →
          </Link>
        </div>
      </div>
    </section>
  );
}

/** A count of the server's as a step of the instrument. */
function stepOf(count: LineCount): CountStep {
  return { at: count.at, value: count.count };
}

/** The lines like it over one hour or day, in Explore. */
function leadOf(query: string, step: CountStep, width: number): Lead {
  return {
    href: exploreWith("logs", {
      q: query,
      from: new Date(Date.parse(step.at)).toISOString(),
      to: new Date(Date.parse(step.at) + width).toISOString(),
    }),
    says: "Click to open those lines",
  };
}
