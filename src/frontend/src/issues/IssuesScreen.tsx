import { useState } from "react";
import { Link } from "react-router";

import type { IssueState } from "../api/types";
import { useShell } from "../app/shellContext";
import { formatCount, formatTime } from "../logs/format";
import { ScreenBar } from "../ui/ScreenBar";
import { IssueTrend } from "./IssueTrend";
import { issueTitle, useIssues } from "./useIssues";
import "./issues.css";

/** The state filters, as the server takes them. */
const states: [IssueState | "all", string][] = [
  ["Open", "Open"],
  ["Resolved", "Resolved"],
  ["Ignored", "Ignored"],
  ["all", "All"],
];

/**
 * The issues (VEY-98, ADR 0036) in the Forecast look: errors grouped by service, exception type, and function, those
 * with the most errors in the time range first. Console has its own screen; both read the same answer.
 *
 * @returns The screen.
 */
export function IssuesScreen() {
  const { status } = useShell();
  const [state, setState] = useState<IssueState | "all">("Open");
  const list = useIssues(state, status.environment);

  return (
    <main className="issues">
      <ScreenBar trail={[{ label: "Issues" }]} />
      <h1>Issues</h1>
      <p className="issues-lead">Errors of one kind from one place, grouped as they arrive.</p>
      <div className="seg" role="group" aria-label="State">
        {states.map(([value, label]) => (
          <button key={value} type="button" aria-pressed={state === value} onClick={() => setState(value)}>
            {label}
          </button>
        ))}
      </div>
      {list.error && (
        <p className="issues-error" role="alert">
          Could not refresh: {list.error}
        </p>
      )}
      {list.items === null ? (
        <p>Reading the issues…</p>
      ) : list.items.length === 0 ? (
        <p>No issue matches.</p>
      ) : (
        <ul className="issues-list">
          {list.items.map((issue) => (
            <li key={issue.id}>
              <Link to={`/issues/${issue.id}`}>{issueTitle(issue)}</Link>
              <span>
                {issue.service} · {formatCount(issue.count)} errors · last {formatTime(issue.lastSeen)}
                {issue.regressedAt && issue.state === "Open" ? " · regressed" : ""}
              </span>
              <IssueTrend
                points={issue.trend}
                label={issueTitle(issue)}
                lead={{ href: `/issues/${issue.id}`, says: "Click to open the issue" }}
              />
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
