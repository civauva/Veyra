import type { AlertDetails } from "../api/types";
import { HelpTip } from "../ui/HelpTip";
import { formatClock } from "../logs/format";
import { TopErrorBars } from "./AlertBreakdowns";

/** Props for {@link TopErrors}. */
interface TopErrorsProps {
  /** The alert, with its most frequent errors. */
  alert: AlertDetails;
}

/**
 * The error messages the service logged most while the alert was open, counted by exact message, as the shared ranked
 * bars (ADR 0058), each opening its records in Explore. For an agent losing telemetry, the warnings its agent wrote,
 * which say why (ADR 0032).
 */
export function TopErrors({ alert }: TopErrorsProps) {
  const opened = new Date(new Date(alert.openedAt).getTime() - alert.windowSeconds * 1000);
  const agent = alert.rule === "agent-loss";
  const title = agent ? "What the agent wrote" : "Most frequent errors";

  return (
    <section className="glass alert-panel" aria-labelledby="alert-top-errors">
      <div className="alert-name">
        <h2 id="alert-top-errors" className="cap">
          {title} since {formatClock(opened)}
        </h2>
        <HelpTip label={title}>
          {agent
            ? "The warnings the Veyra agent on this host wrote while it lost telemetry, most frequent first. They say " +
              "whether it ran out of memory or could not send; How to fix says what to do about each."
            : "The error messages the service logged most, from the window that opened the alert until it resolved, " +
              "counted by exact message. A message with a changing value in it, such as an order number, counts once " +
              "per value."}
        </HelpTip>
      </div>
      {alert.topErrors.length === 0 ? (
        <p className="fine">No error records in this period.</p>
      ) : (
        <TopErrorBars alert={alert} />
      )}
    </section>
  );
}
