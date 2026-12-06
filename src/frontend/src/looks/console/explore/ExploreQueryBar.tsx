import { useState, type FormEvent } from "react";
import { useSearchParams } from "react-router";

import type { ExploreSignal } from "../../../api/types";
import { useShell } from "../../../app/shellContext";
import { exportLogs } from "../../../logs/exportLink";
import { filtersFromUrl } from "../../../logs/logFilters";
import { useSavedViews } from "../../../logs/useSavedViews";
import { useIsPreview } from "../../../session/useIsPreview";
import { useSensitiveShown } from "../../../session/useSensitiveShown";
import { HelpTip } from "../../../ui/HelpTip";
import { bodySearchOffWords } from "../../../ui/hidden";
import { useViewMode } from "../../../ui/ViewToggle";
import { SaveViewMenu, ViewsMenu } from "../ConsoleLogs";
import { ConsoleMenu } from "../ConsoleMenu";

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
  /** Whether the server could not parse the query, which marks the box. */
  invalid: boolean;
}

/**
 * Explore's one query bar (ADR 0058): the query as text the server parses for every signal (ADR 0024), the saved
 * views, which are the Log explorer's and run on any tab, and the logs' export. The time is the top bar's.
 *
 * @param props - The query, the open tab, how to run another query, and whether it parsed.
 */
export function ExploreQueryBar({ query, signal, run, invalid }: ExploreQueryBarProps) {
  const [params] = useSearchParams();
  const [mode] = useViewMode();
  const { status, time } = useShell();
  const views = useSavedViews("logs");
  const preview = useIsPreview();
  const sensitive = useSensitiveShown();
  const [draft, setDraft] = useState({ for: query, text: query });
  const text = draft.for === query ? draft.text : query;
  const currentView = views.views?.find((view) => view.query.trim() === query.trim()) ?? null;

  function submit(event: FormEvent) {
    event.preventDefault();
    setDraft({ for: text.trim(), text: text.trim() });
    run(text);
  }

  return (
    <>
      <div className="ex-bar">
        <form className="cn-query ex-query" role="search" aria-label="Query" onSubmit={submit}>
          <label className={invalid ? "cn-query-input bad" : "cn-query-input"}>
            <span className="visually-hidden">Query</span>
            <span aria-hidden="true">⌕</span>
            <input
              value={text}
              spellCheck={false}
              placeholder={
                sensitive.logBodies
                  ? 'service:orders AND level>=warning "timed out"'
                  : "service:orders AND level>=warning"
              }
              aria-invalid={invalid ? true : undefined}
              aria-describedby={
                [invalid ? "cn-query-problem" : null, sensitive.logBodies ? null : "cn-query-off"]
                  .filter(Boolean)
                  .join(" ") || undefined
              }
              onChange={(event) => setDraft({ for: query, text: event.target.value })}
            />
          </label>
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
            <code>span:</code>, and <code>stack:</code>; traces match words in the request&apos;s name; metrics keep to
            one <code>service:</code>, <code>host:</code>, or <code>env:</code>. A tab that cannot use a term is greyed
            and says why. The time comes from the top bar.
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
        </div>
      </div>
      {!sensitive.logBodies && (
        <p id="cn-query-off" className="cn-query-off">
          {bodySearchOffWords}
        </p>
      )}
    </>
  );
}
