import { Link } from "react-router";

import type { CodeView } from "../../api/types";
import { formatCount, formatTime } from "../../logs/format";
import type { StackFrame } from "../../logs/stackTrace";
import { useFrameCode } from "../../logs/useFrameCode";

/** Props for {@link ConsoleFrameCode}. */
export interface ConsoleFrameCodeProps {
  /** The service that wrote the record, whose code source is read. */
  service: string;
  /** The frame, with its file, line, and place. */
  frame: StackFrame;
  /** The commit the record's resource names in `vcs.ref.head.revision`, or null to read the branch. */
  revision: string | null;
  /** The searched window, over which the frame's records are counted. */
  window: { from: string; to: string };
  /** Runs a query on the Logs screen, to show the records that passed the frame. */
  onSearch(query: string): void;
}

/**
 * The code around one stack frame and how often the service failed there (ADR 0034). The server reads the lines from
 * the service's code source, at the record's commit when it names one; the count is the logs summary of
 * `service:… stack:"<file>:<line>"` over the searched window, and Show them runs that query.
 */
export function ConsoleFrameCode({ service, frame, revision, window, onSearch }: ConsoleFrameCodeProps) {
  const { code, count, query } = useFrameCode(service, frame, revision, window);

  return (
    <div className="cn-frame-code">
      {query && (
        <p className="cn-frame-count" role="status">
          {count === null ? (
            "Counting the records that passed here…"
          ) : (
            <>
              <b>{formatCount(count.total)}</b> {count.total === 1 ? "record" : "records"} of {service} in this range
              passed here
              {count.first && count.last && (
                <>
                  {" "}
                  · first {formatTime(count.first)} · last {formatTime(count.last)}
                </>
              )}
            </>
          )}{" "}
          <button type="button" className="cn-frame-show" onClick={() => onSearch(query)}>
            Show them
          </button>
        </p>
      )}
      {code.kind === "reading" && <p className="cn-empty-line">Reading the code…</p>}
      {code.kind === "problem" && (
        <p className="cn-frame-problem">
          {code.message}
          {code.problem === "NoSource" && (
            <>
              {" "}
              <Link to="/settings?section=Code">Code sources</Link>
            </>
          )}
        </p>
      )}
      {code.kind === "read" && <Lines view={code.view} />}
    </div>
  );
}

/** The lines with their numbers, the frame's line marked, and where they come from. */
function Lines({ view }: { view: CodeView }) {
  return (
    <>
      <p className="cn-frame-where">
        {view.repository} · {view.path} ·{" "}
        {view.isCommit
          ? `commit ${view.revision.slice(0, 10)}`
          : `branch ${view.revision}; the build that wrote the record may differ`}
      </p>
      <ol
        className="cn-frame-lines"
        aria-label={`${view.path}, lines ${view.firstLine} to ${view.firstLine + view.lines.length - 1}`}
      >
        {view.lines.map((text, at) => {
          const number = view.firstLine + at;

          return (
            <li
              key={number}
              className={number === view.line ? "hit" : undefined}
              aria-current={number === view.line ? "true" : undefined}
            >
              <span className="cn-frame-number" aria-hidden="true">
                {number}
              </span>
              <code>{text || " "}</code>
            </li>
          );
        })}
      </ol>
    </>
  );
}
