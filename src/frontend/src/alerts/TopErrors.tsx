import { Link } from "react-router";

import type { AlertDetails } from "../api/types";
import { HelpTip } from "../ui/HelpTip";
import { formatClock, formatCount } from "../logs/format";
import { defaultFilters, filtersToUrl } from "../logs/logFilters";
import { SensitiveText } from "../ui/HiddenValue";
import { isHidden } from "../ui/hidden";

/** The service name the Veyra agent gives its own lines (ADR 0032). */
const agentService = "otelcol-contrib";

/** Props for {@link TopErrors}. */
interface TopErrorsProps {
  /** The alert, with its most frequent errors. */
  alert: AlertDetails;
}

/**
 * The error messages the service logged most while the alert was open, counted by exact message, each with a link to
 * its records in the Log Explorer. For an agent losing telemetry, the warnings its agent wrote, which say why
 * (ADR 0032).
 */
export function TopErrors({ alert }: TopErrorsProps) {
  const most = Math.max(1, ...alert.topErrors.map((group) => group.count));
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
        <ol className="top-errors">
          {alert.topErrors.map((group, index) => (
            // A hidden message reads the same as the next hidden one (ADR 0047), so its place keeps the key apart.
            <li key={`${index} ${group.message}`}>
              <span className="top-error-what">
                <SensitiveText value={group.message}>
                  <code title={group.message}>{group.message}</code>
                </SensitiveText>
                <small>
                  first {formatClock(group.first)} · last {formatClock(group.last)}
                </small>
                <span className="top-error-share" style={{ width: `${(group.count / most) * 100}%` }} />
              </span>
              <b className="top-error-count">{formatCount(group.count)}</b>
              <Link
                className="step-button"
                to={`/logs?${filtersToUrl({
                  ...defaultFilters,
                  range: "24h",
                  // The agent's lines are its own service's, at warning and worse (ADR 0032).
                  minimumSeverity: agent ? "Warning" : "Error",
                  services: [agent ? agentService : alert.block.name],
                  // The words of a hidden message are not searched (ADR 0047); the service's errors are listed instead.
                  text: isHidden(group.message) ? "" : group.message,
                })}`}
                aria-label={isHidden(group.message) ? "Logs of these errors" : `Logs with “${group.message}”`}
              >
                Logs
              </Link>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
