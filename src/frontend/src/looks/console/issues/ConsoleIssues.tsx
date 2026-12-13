import { useState } from "react";
import { Link } from "react-router";

import type { IssueItem, IssueState } from "../../../api/types";
import { useAssistantPage } from "../../../assistant";
import { useShell } from "../../../app/shellContext";
import { IssueTrend } from "../../../issues/IssueTrend";
import { issueTitle, useIssues } from "../../../issues/useIssues";
import { formatCount } from "../../../logs/format";
import { formatClockTime } from "../../../metrics/metricFormat";
import { HelpTip } from "../../../ui/HelpTip";
import { ScreenBar } from "../../../ui/ScreenBar";
import { useViewMode } from "../../../ui/ViewToggle";
import { issuesAssistant } from "./ConsoleIssues.assistant";
import "./consoleIssues.css";

/** The state filters, as the server takes them. */
const states: [IssueState | "all", string][] = [
  ["Open", "Open"],
  ["Resolved", "Resolved"],
  ["Ignored", "Ignored"],
  ["all", "All"],
];

/**
 * Console's issues (VEY-98, ADR 0036): errors grouped by service, exception type, and the function they were caught
 * in, seen in the top bar's time range, those with the most errors first. The server groups, counts, filters, and
 * orders them; a regression and an issue new in a release say so.
 */
export function ConsoleIssues() {
  const [viewMode] = useViewMode();
  const { status } = useShell();
  const [state, setState] = useState<IssueState | "all">("Open");
  const list = useIssues(state, status.environment);
  const items = list.items ?? [];
  // Only the open issues say how the page stands; another state would leave them out.
  useAssistantPage(issuesAssistant, state === "Open" ? list.items : null, null);

  return (
    <main className="cn-screen is" data-view={viewMode}>
      <ScreenBar trail={[{ label: "Issues" }]} view />
      <div className="cn-head" data-assistant-part="state">
        <div>
          <h1>Issues</h1>
          <p>Errors of one kind from one place, grouped as they arrive. Resolve one when it is fixed.</p>
        </div>
      </div>

      {list.error && (
        <p className="cn-error" role="alert">
          Could not refresh: {list.error}
        </p>
      )}

      <section className="cn-card" aria-labelledby="is-list" data-assistant-part="list">
        <header>
          <h2 id="is-list">Issues</h2>
          <HelpTip label="Issues">
            Every caught exception a service logs joins the issue of its type and the function it was caught in
            (code.function.name), or of its message when the function is not sent. The list holds the issues seen in the
            time range, those with the most errors first. A resolved issue that comes back opens again as a regression,
            with the release it came back in.
          </HelpTip>
          <div className="cn-seg is-states" role="group" aria-label="State" data-assistant-part="states">
            {states.map(([value, label]) => (
              <button key={value} type="button" aria-pressed={state === value} onClick={() => setState(value)}>
                {label}
              </button>
            ))}
          </div>
        </header>
        {list.items === null ? (
          <p className="cn-empty">Reading the issues…</p>
        ) : items.length === 0 ? (
          <p className="cn-empty">
            {state === "Open"
              ? "No open issue in this range. Errors that a service logs with an exception become issues here."
              : "No issue matches."}
          </p>
        ) : (
          <div className="cn-table-scroll">
            <table className="cn-table">
              <thead>
                <tr>
                  <th scope="col">Issue</th>
                  <th scope="col" className="num">
                    Errors
                  </th>
                  <th scope="col" className="num wide advanced-only">
                    Users
                  </th>
                  <th scope="col" className="wide advanced-only">
                    Trend
                  </th>
                  <th scope="col" className="wide">
                    Last seen
                  </th>
                  <th scope="col" className="wide advanced-only">
                    First seen
                  </th>
                </tr>
              </thead>
              <tbody>
                {items.map((issue) => (
                  <IssueRow key={issue.id} issue={issue} />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}

/** One issue: its title, where it is, what it says about releases, and its figures of the range. */
function IssueRow({ issue }: { issue: IssueItem }) {
  return (
    <tr>
      <td>
        <Link className="cn-table-name is-title" to={`/issues/${issue.id}`}>
          {issueTitle(issue)}
        </Link>
        <span className="is-where">
          {issue.service}
          {issue.function && <span className="advanced-only"> · {issue.function}</span>}
          {issue.state !== "Open" && <span className="cn-pill">{issue.state}</span>}
          {issue.regressedAt && (
            <span className="cn-pill bad">
              Regressed{issue.regressedVersion ? ` in ${issue.regressedVersion}` : ""}
            </span>
          )}
          {issue.newInRelease && issue.firstVersion && (
            <span className="cn-pill warn">New in {issue.firstVersion}</span>
          )}
        </span>
      </td>
      <td className="num">{formatCount(issue.count)}</td>
      <td className="num wide advanced-only">{formatCount(issue.users)}</td>
      <td className="wide advanced-only">
        <IssueTrend
          points={issue.trend}
          label={`${issueTitle(issue)} over the range`}
          lead={{ href: `/issues/${issue.id}`, says: "Click to open the issue" }}
        />
      </td>
      <td className="wide">{formatClockTime(issue.lastSeen)}</td>
      <td className="wide advanced-only">{formatClockTime(issue.firstSeen)}</td>
    </tr>
  );
}
