import { Link, useParams, useSearchParams } from "react-router";

import { formatCount, formatTime } from "../logs/format";
import { ScreenBar } from "../ui/ScreenBar";
import { IssueTrend } from "./IssueTrend";
import { issueTitle, useIssue, useMayChangeIssues } from "./useIssues";
import "./issues.css";
import { exploreQuery } from "../explore/exploreAddress";

/**
 * One issue (VEY-98, ADR 0036) in the Forecast look: what and where it is, Resolve, Ignore, and Reopen for Editors,
 * its figures of the time range, and a link to its errors on the Logs screen. Console has a fuller screen.
 *
 * @returns The screen.
 */
export function IssueScreen() {
  const { id = "" } = useParams();
  const [params] = useSearchParams();
  const view = useIssue(Number(id));
  const mayChange = useMayChangeIssues();
  const details = view.details;

  if (view.notFound || !details) {
    return (
      <main className="issues">
        <ScreenBar trail={[{ label: "Issues", to: "/issues" }, { label: "…" }]} />
        <p>{view.notFound ? "This issue does not exist." : "Reading the issue…"}</p>
      </main>
    );
  }

  const { issue, query } = details;
  const lead = [
    issue.service,
    issue.state,
    `${formatCount(issue.count)} errors in the range`,
    `${formatCount(issue.users)} users`,
    `first ${formatTime(issue.firstSeen)}`,
    `last ${formatTime(issue.lastSeen)}`,
  ].join(" · ");

  return (
    <main className="issues">
      <ScreenBar trail={[{ label: "Issues", to: "/issues" }, { label: `#${issue.id}` }]} />
      <h1>{issueTitle(issue)}</h1>
      <p className="issues-lead">{lead}</p>
      <IssueTrend points={issue.trend} label="Errors over the range" window={view.window} query={query} />
      {mayChange && (
        <p>
          {issue.state === "Open" ? (
            <>
              <button type="button" className="button" disabled={view.saving} onClick={() => view.change("resolve")}>
                Resolve
              </button>{" "}
              <button type="button" className="button" disabled={view.saving} onClick={() => view.change("ignore")}>
                Ignore
              </button>
            </>
          ) : (
            <button type="button" className="button" disabled={view.saving} onClick={() => view.change("reopen")}>
              Reopen
            </button>
          )}
        </p>
      )}
      <Link to={exploreQuery("logs", query, params)}>Its errors in Logs →</Link>
    </main>
  );
}
