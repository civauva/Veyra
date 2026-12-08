import { useCallback } from "react";
import { Link } from "react-router";

import type { Trace, TraceSpan } from "../../../api/types";
import { requestCancelledId, storyStrip, type TraceStory } from "../../../traces/traceStory";
import { HelpTip } from "../../../ui/HelpTip";
import { SensitiveText } from "../../../ui/HiddenValue";
import { SpanStrip, type Lead, type StripSpan } from "../../../ui/instruments";
import { ConsoleIcon } from "../ConsoleIcon";
import { FailurePath } from "./FailurePath";

/** Props for {@link TraceStoryCard}. */
export interface TraceStoryCardProps {
  /** The trace. */
  trace: Trace;
  /** The request's own span. */
  root: TraceSpan;
  /** What the trace tells. */
  story: TraceStory;
  /** Explore's logs with the trace's error lines. */
  errorLines: string;
  /** Shows a span on the waterfall and beside it. */
  onSpan: (spanId: string) => void;
}

/**
 * What happened to a failed trace and how to fix it (VEY-217): the known error's headline and meaning from the
 * server's catalogue (ADR 0062), the places the request passed with its steps numbered, the request in time with the
 * failed call, the time it waited and failed, and the moment its caller cancelled, then the steps of the fix and the
 * service's own code where the error went unhandled.
 */
export function TraceStoryCard({ trace, root, story, errorLines, onSpan }: TraceStoryCardProps) {
  const { diagnosis, failed } = story;
  const strip = storyStrip(trace, story);
  const spanLead = useCallback(
    (one: StripSpan): Lead => ({ onOpen: () => onSpan(one.id), says: "Click to show the span" }),
    [onSpan],
  );
  const message =
    failed?.events.find((one) => one.name === "exception")?.attributes["exception.message"] ?? failed?.statusMessage;

  return (
    <section className="cn-card tr-story" id="tr-story" aria-labelledby="tr-story-title" data-assistant-part="story">
      <header>
        <h2 id="tr-story-title">What happened</h2>
        <HelpTip label="What happened">
          Why this request failed and what to do about it. Veyra reads the failed spans&apos; errors and, when it knows
          one, says what it means and how to fix it. The path shows where the request went, with the steps numbered in
          the order they happened; the timeline shows the request and the call that failed, in time. Click a bar to show
          its span.
        </HelpTip>
        {diagnosis?.id === requestCancelledId && <span className="cn-pill ok">The database is fine</span>}
      </header>
      <div className="sq-pad tr-story-body">
        <div className="tr-story-lead">
          <span className="tr-story-bulb" aria-hidden="true">
            <ConsoleIcon name="bulb" size={20} />
          </span>
          {diagnosis ? (
            <p>
              <b>{diagnosis.headline}</b> {diagnosis.meaning}
            </p>
          ) : (
            <p>
              <b>{failed ? `${failed.name} in ${failed.service} failed.` : `${root.name} failed.`}</b>{" "}
              {message ? <SensitiveText value={message} /> : "Its span says no more."} Veyra does not know this error
              yet; its lines and its stack below say where it came from.
            </p>
          )}
        </div>
        <FailurePath story={story} root={root} />
        <SpanStrip
          title="The request in time"
          caption={strip.caption}
          start={trace.summary.start}
          durationMs={trace.summary.durationMs}
          spans={strip.spans}
          records={[]}
          flags={strip.flags}
          span={spanLead}
          record={() => null}
        />
        {diagnosis && diagnosis.fix.length > 0 && (
          <div className="tr-story-fix">
            <h3>How to fix it</h3>
            <ol>
              {diagnosis.fix.map((step) => (
                <li key={step} className={/^(ignore|do not|don't)\b/i.test(step) ? "warn" : undefined}>
                  {step}
                </li>
              ))}
            </ol>
          </div>
        )}
        <div className="tr-story-links">
          {story.frames.map((frame) => (
            <Link key={frame.text} className="cn-button tr-story-code" to={errorLines} title={frame.method}>
              <ConsoleIcon name="code" />
              {frame.place?.replace(":line ", ":")}
            </Link>
          ))}
          <Link className="cn-button" to={errorLines}>
            <ConsoleIcon name="logs" />
            {story.line ? "The error line" : "Lines of this trace"}
          </Link>
        </div>
      </div>
    </section>
  );
}
