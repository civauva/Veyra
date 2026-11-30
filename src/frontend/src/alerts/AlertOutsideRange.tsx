import { Link, useLocation } from "react-router";

import type { AlertDetails } from "../api/types";
import { useShell } from "../app/shellContext";
import { formatClock } from "../logs/format";
import { shortDate } from "../time/zone";

/** How far before the alert opened its own time starts, to show what normal looked like. */
const before = 30 * 60_000;

/** How far past its end or its last check its own time runs, to show that it stayed resolved. */
const after = 10 * 60_000;

/** Props for {@link AlertOutsideRange}. */
export interface AlertOutsideRangeProps {
  /** The alert, with when it opened, was last checked, and resolved. */
  alert: AlertDetails;
}

/**
 * Says when an alert lies outside the range the top bar chose, so its chart shows none of it, and offers the alert's
 * own time as the range (ADR 0022): from half an hour before it opened to ten minutes after it ended. Nothing shows
 * when the alert is in view, or outside a shell.
 */
export function AlertOutsideRange({ alert }: AlertOutsideRangeProps) {
  const { time } = useShell();
  const { pathname } = useLocation();

  if (!time) {
    return null;
  }

  const chosen = time.window();
  const opened = Date.parse(alert.openedAt);
  const ended = Date.parse(alert.resolvedAt ?? alert.updatedAt);

  if (ended >= Date.parse(chosen.from) && opened <= Date.parse(chosen.to)) {
    return null;
  }

  // A window of one's own, as the address names it (ADR 0022).
  const search = new URLSearchParams({
    from: new Date(opened - before).toISOString(),
    to: new Date(ended + after).toISOString(),
  }).toString();

  return (
    <p className="alert-outside" role="note">
      The alert was open on {shortDate(opened)} from {formatClock(alert.openedAt)} to{" "}
      {formatClock(alert.resolvedAt ?? alert.updatedAt)}, outside the chosen range.{" "}
      <Link className="link-button" to={`${pathname}?${search}`}>
        Show the alert&apos;s time
      </Link>
    </p>
  );
}
