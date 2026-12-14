import { useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router";

import type { ExploreSignal, LogQueryTerm } from "../../../api/types";
import { useShell } from "../../../app/shellContext";
import { useDraftParse } from "../../../explore/useDraftParse";
import { newLogRulePath } from "../../../alerts/rulePath";
import { exportLogs } from "../../../logs/exportLink";
import { filtersFromUrl } from "../../../logs/logFilters";
import type { QueryProblem } from "../../../logs/useLogQueryTerms";
import { useSavedViews } from "../../../logs/useSavedViews";
import { useMayEdit } from "../../../session/useMayEdit";
import { useIsPreview } from "../../../session/useIsPreview";
import { useSensitiveShown } from "../../../session/useSensitiveShown";
import { HelpTip } from "../../../ui/HelpTip";
import { bodySearchOffWords } from "../../../ui/hidden";
import { useViewMode } from "../../../ui/ViewToggle";
import { SaveViewMenu, ViewsMenu } from "../ConsoleLogs";
import { ConsoleMenu } from "../ConsoleMenu";
import { QueryInput } from "./QueryInput";

/** Props for {@link ExploreQueryBar}. */
export interface ExploreQueryBarProps {
  /** The query that runs, from the address. */
  query: string;
  /** The open tab, which decides whether the logs' export is offered. */
  signal: ExploreSignal;
  /**
   * Runs a query.
   *
   * @param next - The query.
   */
  run(next: string): void;
  /** The terms of the query that runs, as Explore parsed it. */
  terms: LogQueryTerm[];
  /** Why the query that runs did not parse, which marks the box; null when it did. */
  problem: QueryProblem | null;
  /** The window the query runs in, held for it, where suggestions are read. */
  window: { from: string; to: string };
  /**
   * Takes the place under the query where the open tab puts its filters, so they sit with the query they edit rather
   * than below the tab's answer; left out for none.
   */
  filtersRef?: (element: HTMLDivElement | null) => void;
}

/**
 * Explore's one query bar (ADR 0058): the query as text the server parses for every signal (ADR 0024), the saved
 * views, which are the Log explorer's and run on any tab, and the logs' export. The time is the top bar's.
 *
 * @param props - The query, the open tab, how to run another query, its parse, the window it runs in, and where the
 *   filters go.
 */
export function ExploreQueryBar({ query, signal, run, terms, problem, window, filtersRef }: ExploreQueryBarProps) {
  const [params] = useSearchParams();
  const [mode] = useViewMode();
  const { status, time } = useShell();
  const views = useSavedViews("logs");
  const preview = useIsPreview();
  const mayAlert = useMayEdit("alerts") && !preview;
  const sensitive = useSensitiveShown();
  const [draft, setDraft] = useState({ for: query, text: query });
  const text = draft.for === query ? draft.text : query;
  const currentView = views.views?.find((view) => view.query.trim() === query.trim()) ?? null;
  const parsed = useDraftParse(text, { text: query, terms, problem });
  // While the typed query differs from the one that runs, the bar says where the typed one stops before it runs.
  const draftProblem = text !== query && parsed?.text === text ? parsed.problem : null;
  const invalid = problem !== null;

  function submit(event: FormEvent) {
    event.preventDefault();
    setDraft({ for: text.trim(), text: text.trim() });
    run(text);
  }

  return (
    <>
      <div className="ex-bar" data-assistant-part="query">
        <div className="ex-bar-row">
          <form className="cn-query ex-query" role="search" aria-label="Query" onSubmit={submit}>
            <QueryInput
              value={text}
              onChange={(next) => setDraft({ for: query, text: next })}
              parsed={parsed}
              invalid={invalid}
              scope={{ from: window.from, to: window.to, environment: status.environment }}
              placeholder={
                sensitive.logBodies
                  ? 'service:orders AND level>=warning "timed out"'
                  : "service:orders AND level>=warning"
              }
              describedBy={
                [
                  invalid ? "cn-query-problem" : null,
                  draftProblem ? "ex-draft-problem" : null,
                  sensitive.logBodies ? null : "cn-query-off",
                ]
                  .filter(Boolean)
                  .join(" ") || undefined
              }
            />
            <button type="submit" className="cn-button primary">
              ▶ Run
            </button>
            <HelpTip label="Query">
              One query for every tab, its terms joined with AND or a space: <code>service:</code>, <code>env:</code>,{" "}
              <code>host:</code>, <code>trace:</code>
              {sensitive.requestDetails && (
                <>
                  , any attribute as <code>key:value</code>
                </>
              )}
              , and words or &quot;quoted phrases&quot;. Logs also read <code>level:</code>, <code>level&gt;=</code>,{" "}
              <code>span:</code>, and <code>stack:</code>
              {sensitive.requestDetails && (
                <>
                  , and more: <code>OR</code>, <code>NOT</code> or <code>-</code>, brackets,{" "}
                  <code>Elapsed&gt;2000</code>, <code>Tenant!=acme</code>, <code>Tenant in [acme, initech]</code>,{" "}
                  <code>Tenant:ac*</code>, and <code>has:Tenant</code>. While you type a property, its names and recent
                  values are offered
                </>
              )}
              ; traces match words in the request&apos;s name; metrics keep to one <code>service:</code>,{" "}
              <code>host:</code>, or <code>env:</code>. A tab that cannot use a term is greyed and says why. A query
              that would test too many lines one by one is refused with how to ask instead. The time comes from the top
              bar.
            </HelpTip>
          </form>
          <div className="cn-head-actions ex-actions">
            {time?.live && (
              <span className="cn-live-pill">
                <span className="cn-dot ok" aria-hidden="true" />
                Live
              </span>
            )}
            <ViewsMenu
              views={views.views}
              current={currentView?.id ?? null}
              onOpen={(viewQuery) => run(viewQuery)}
              onDelete={preview ? undefined : (id) => void views.remove(id)}
            />
            {!preview && <SaveViewMenu query={query} onSave={views.save} />}
            {signal === "logs" && (
              <ConsoleMenu button={<>Export ▾</>} buttonClass="cn-button" menuLabel="Export" menuClass="cn-menu-export">
                {(close) => (
                  <>
                    <p className="cn-menu-cap">Every matching line · from the server</p>
                    {(["ndjson", "csv"] as const).map((format) => (
                      <button
                        key={format}
                        type="button"
                        className="cn-menu-option"
                        onClick={() => {
                          exportLogs(filtersFromUrl(params), status.environment, format, mode === "simple");
                          close();
                        }}
                      >
                        {format === "ndjson" ? "NDJSON, one record a line" : "CSV, for a spreadsheet"}
                      </button>
                    ))}
                    <p className="cn-menu-note">Up to the export limit an Admin sets in Settings.</p>
                  </>
                )}
              </ConsoleMenu>
            )}
            {signal === "logs" && mayAlert && query.trim() !== "" && !invalid && (
              // A rule on the query, counted as lines are written (ADR 0060), starts from the query and its environment.
              <Link
                className="cn-button"
                to={newLogRulePath(query, status.environment)}
                title="Alert when this query matches too many or too few lines"
              >
                Alert on this
              </Link>
            )}
          </div>
        </div>
        <div className="ex-filters" ref={filtersRef} />
      </div>
      {draftProblem && (
        <p id="ex-draft-problem" className="cn-query-problem" aria-live="polite">
          ⚠ {draftProblem.position === null ? "" : `At ${draftProblem.position + 1}: `}
          {draftProblem.message}
        </p>
      )}
      {!sensitive.logBodies && (
        <p id="cn-query-off" className="cn-query-off">
          {bodySearchOffWords}
        </p>
      )}
    </>
  );
}
