import { Link, useNavigate, useParams, useSearchParams } from "react-router";

import type { IssueItem } from "../../../api/types";
import { useAssistantPage } from "../../../assistant";
import { IssueTrend } from "../../../issues/IssueTrend";
import { issueTitle, useIssue, useIssueRecords, useMayChangeIssues } from "../../../issues/useIssues";
import { formatCount } from "../../../logs/format";
import { formatClockTime } from "../../../metrics/metricFormat";
import { levelName } from "../../../logs/levelWords";
import { HelpTip } from "../../../ui/HelpTip";
import { ScreenBar } from "../../../ui/ScreenBar";
import { useViewMode } from "../../../ui/ViewToggle";
import { ConsoleStackTrace } from "../ConsoleStackTrace";
import { SqlFigure } from "../database/sqlParts";
import { issueAssistant } from "./ConsoleIssue.assistant";
import "./consoleIssues.css";
import { SensitiveText } from "../../../ui/HiddenValue";
import { exploreQuery } from "../../../explore/exploreAddress";

/**
 * Console's issue (VEY-98, ADR 0036): what it is and where, Resolve, Ignore, and Reopen for Editors, its figures of the
 * time range, the stack trace of its latest error as frames, its routes, and its latest errors, which open the Logs
 * screen with the same query.
 */
export function ConsoleIssue() {
  const navigate = useNavigate();
  const [viewMode] = useViewMode();
  const { id = "" } = useParams();
  const [params] = useSearchParams();
  const view = useIssue(Number(id));
  const mayChange = useMayChangeIssues();
  const records = useIssueRecords(view.details?.query ?? null);
  useAssistantPage(issueAssistant, view.details ?? null, null);

  if (view.notFound) {
    return (
      <main className="cn-screen is">
        <ScreenBar trail={[{ label: "Issues", to: "/issues" }, { label: "Not found" }]} />
        <p className="cn-empty">This issue does not exist, or it was deleted after 90 days without an error.</p>
      </main>
    );
  }

  const details = view.details;

  if (!details) {
    return (
      <main className="cn-screen is">
        <ScreenBar trail={[{ label: "Issues", to: "/issues" }, { label: "…" }]} />
        <p className="cn-empty">{view.error ? `The issue could not be read: ${view.error}` : "Reading the issue…"}</p>
      </main>
    );
  }

  const { issue, routes, query } = details;
  const latest = records?.[0];
  const stack = latest?.attributes["exception.stacktrace"];
  // The errors over the range the page shows, in Explore (ADR 0022).
  const logs = exploreQuery("logs", query, params);

  return (
    <main className="cn-screen is" data-view={viewMode}>
      <ScreenBar trail={[{ label: "Issues", to: "/issues" }, { label: `#${issue.id}` }]} view />
      <div className="cn-head" data-assistant-part="head">
        <div>
          <h1 className="is-heading">{issueTitle(issue)}</h1>
          <p>
            {issue.service}
            {issue.environment ? ` · ${issue.environment}` : ""}
            {issue.function ? ` · ${issue.function}` : ""} · <code>{issue.type}</code>
          </p>
          <StateLine issue={issue} />
        </div>
        {mayChange && (
          <div className="cn-head-actions">
            {issue.state === "Open" ? (
              <>
                <button
                  type="button"
                  className="cn-button primary"
                  disabled={view.saving}
                  onClick={() => view.change("resolve")}
                >
                  Resolve
                </button>
                <button
                  type="button"
                  className="cn-button"
                  disabled={view.saving}
                  onClick={() => view.change("ignore")}
                >
                  Ignore
                </button>
              </>
            ) : (
              <button type="button" className="cn-button" disabled={view.saving} onClick={() => view.change("reopen")}>
                Reopen
              </button>
            )}
          </div>
        )}
      </div>

      {view.error && (
        <p className="cn-error" role="alert">
          {view.error}
        </p>
      )}

      <section className="sq-figures is-figures" aria-label="Figures" data-assistant-part="figures">
        <SqlFigure
          label="Errors"
          value={formatCount(issue.count)}
          detail={`${formatCount(issue.occurrences)} in all`}
          tone={issue.count > 0 && issue.state === "Open" ? "bad" : undefined}
          help="Errors of this issue in the time range, and in all since it was first seen."
          onOpen={() => void navigate(logs)}
        />
        <SqlFigure
          label="Users"
          value={formatCount(issue.users)}
          detail="reached in the range"
          help="People the errors reached in the range, by the enduser.id the service sends. Zero when it sends none."
        />
        <SqlFigure
          label="First seen"
          value={formatClockTime(issue.firstSeen)}
          detail={issue.firstVersion ? `in ${issue.firstVersion}` : "no release sent"}
          help="When the first error of this issue happened, and in which release (service.version)."
        />
        <SqlFigure
          label="Last seen"
          value={formatClockTime(issue.lastSeen)}
          detail={issue.lastVersion ? `in ${issue.lastVersion}` : "no release sent"}
          help="When its latest error happened, and in which release."
        />
      </section>

      <section className="cn-card" aria-labelledby="is-trend" data-assistant-part="trend">
        <header>
          <h2 id="is-trend">Over the range</h2>
          <HelpTip label="Over the range">
            The issue&apos;s errors in equal parts of the time range, oldest at the left. A part opens its errors in
            Explore. Kept for 30 days.
          </HelpTip>
        </header>
        <div className="is-trend">
          <IssueTrend points={issue.trend} label="Errors over the range" window={view.window} query={query} />
        </div>
      </section>

      {stack && latest && (
        <section className="cn-card" aria-labelledby="is-stack" data-assistant-part="stack">
          <header>
            <h2 id="is-stack">Stack trace</h2>
            <HelpTip label="Stack trace">
              The stack trace of the latest error, with the framework&apos;s frames folded away. A frame of the
              service&apos;s own opens the code around it when its code source is set on Settings.
            </HelpTip>
            <span className="cn-meta">{formatClockTime(latest.timestamp)}</span>
          </header>
          <div className="is-body">
            <ConsoleStackTrace text={stack} skip={null} labelledBy="is-stack" />
          </div>
        </section>
      )}

      {routes.length > 0 && (
        <section className="cn-card advanced-only" aria-labelledby="is-routes" data-assistant-part="routes">
          <header>
            <h2 id="is-routes">Routes</h2>
            <HelpTip label="Routes">The routes (http.route) the issue happened on, the most first.</HelpTip>
          </header>
          <div className="cn-table-scroll">
            <table className="cn-table">
              <thead>
                <tr>
                  <th scope="col">Route</th>
                  <th scope="col" className="num">
                    Errors
                  </th>
                  <th scope="col" className="wide">
                    Last seen
                  </th>
                </tr>
              </thead>
              <tbody>
                {routes.map((route) => (
                  <tr key={route.route}>
                    <td>
                      <code>{route.route}</code>
                    </td>
                    <td className="num">{formatCount(route.count)}</td>
                    <td className="wide">{formatClockTime(route.lastSeen)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* A listing of records, so only Advanced shows it (VEY-242); the stack and the trend say what it is. */}
      <section className="cn-card advanced-only" aria-labelledby="is-records" data-assistant-part="errors">
        <header>
          <h2 id="is-records">Latest errors</h2>
          <HelpTip label="Latest errors">
            The issue&apos;s latest log records in the range. Show all opens the Logs screen with the same query.
          </HelpTip>
          <Link className="cn-meta" to={logs}>
            Show all →
          </Link>
        </header>
        {records === null ? (
          <p className="cn-empty">Reading the errors…</p>
        ) : records.length === 0 ? (
          <p className="cn-empty">No error of this issue in the range.</p>
        ) : (
          <ul className="is-records">
            {records.map((record) => (
              <li key={record.id}>
                <span className="mono">{formatClockTime(record.timestamp)}</span>
                <span className={`cn-level ${record.severity.toLowerCase()}`}>{levelName[record.severity]}</span>
                <span className="is-record-text">
                  <SensitiveText value={record.body} />
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}

/** Whether the issue is resolved, ignored, or came back, with who and when. */
function StateLine({ issue }: { issue: IssueItem }) {
  if (issue.regressedAt && issue.state === "Open") {
    return (
      <p className="is-state bad">
        Came back {formatClockTime(issue.regressedAt)}
        {issue.regressedVersion ? ` in ${issue.regressedVersion}` : ""} after it was resolved
        {issue.resolvedVersion ? ` in ${issue.resolvedVersion}` : ""}.
      </p>
    );
  }

  if (issue.state !== "Open") {
    return (
      <p className="is-state">
        {issue.state} by {issue.stateChangedBy ?? "someone"}
        {issue.stateChangedAt ? ` ${formatClockTime(issue.stateChangedAt)}` : ""}.
      </p>
    );
  }

  return issue.newInRelease && issue.firstVersion ? (
    <p className="is-state warn">New in {issue.firstVersion}.</p>
  ) : null;
}
