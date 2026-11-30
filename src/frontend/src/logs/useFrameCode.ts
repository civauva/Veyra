import { useEffect, useState } from "react";

import { api, ApiError } from "../api/client";
import type { CodeProblem, CodeView } from "../api/types";
import { termText } from "./queryText";
import type { StackFrame } from "./stackTrace";

/** What reading a frame's code gave: the lines, or why there are none (ADR 0034). */
export type FrameCode =
  | { kind: "reading" }
  | { kind: "read"; view: CodeView }
  | { kind: "problem"; problem: CodeProblem | null; message: string };

/** How often the service passed a frame in the window, with the first and last time. */
export interface FrameCount {
  /** The records that passed it, as the server counted them. */
  total: number;
  /** When the first of them was written, or null. */
  first: string | null;
  /** When the last of them was written, or null. */
  last: string | null;
}

/** What {@link useFrameCode} gives a look's frame panel. */
export interface FrameCodeState {
  /** The lines around the frame, or why there are none. */
  code: FrameCode;
  /** How often the service passed the frame; null while counting or for a frame without a place. */
  count: FrameCount | null;
  /** The query that finds those records, `service:… stack:"<file>:<line>"`, or null without a place. */
  query: string | null;
}

/** The answer of one request, remembered with the request it answers. */
interface Answer<T> {
  key: string;
  value: T;
}

/**
 * The code around one stack frame and how often the service failed there (ADR 0034). The server reads the lines from
 * the service's code source (`GET /api/v1/code`), at the record's commit when it names one; the count is the logs
 * summary of `service:… stack:"<file>:<line>"` over the window, and the first and last records are one-record searches.
 *
 * @param service - The service that wrote the record.
 * @param frame - The frame, with its file, line, and place.
 * @param revision - The record's `vcs.ref.head.revision`, or null to read the branch.
 * @param window - The searched window.
 * @returns The code, the count, and the query.
 */
export function useFrameCode(
  service: string,
  frame: StackFrame,
  revision: string | null,
  window: { from: string; to: string },
): FrameCodeState {
  const query = frame.place ? `${termText("service", service)} ${termText("stack", frame.place)}` : null;
  const codeKey = `${service}#${frame.file ?? ""}#${frame.line ?? ""}#${frame.method}#${revision ?? ""}`;
  const countKey = `${query ?? ""}#${window.from}#${window.to}`;
  const [code, setCode] = useState<Answer<FrameCode> | null>(null);
  const [count, setCount] = useState<Answer<FrameCount> | null>(null);
  const { file, line, method } = frame;

  useEffect(() => {
    if (!file || line === null) {
      return undefined;
    }

    const controller = new AbortController();

    api.code({ service, file, line, method: method || null, revision }, controller.signal).then(
      (view) => setCode({ key: codeKey, value: { kind: "read", view } }),
      (failure: unknown) => {
        if (controller.signal.aborted) {
          return;
        }

        const body = failure instanceof ApiError ? (failure.body as { outcome?: CodeProblem } | undefined) : undefined;
        const message = failure instanceof Error ? failure.message : String(failure);
        setCode({ key: codeKey, value: { kind: "problem", problem: body?.outcome ?? null, message } });
      },
    );

    return () => controller.abort();
  }, [codeKey, service, file, line, method, revision]);

  useEffect(() => {
    if (!query) {
      return undefined;
    }

    const controller = new AbortController();
    const params = (more: Record<string, string> = {}) =>
      new URLSearchParams({ q: query, from: window.from, to: window.to, ...more });

    Promise.all([
      api.summarizeLogs(params(), controller.signal),
      api.searchLogs(params({ limit: "1" }), controller.signal),
      api.searchLogs(params({ limit: "1", order: "oldest" }), controller.signal),
    ]).then(
      ([summary, newest, oldest]) =>
        setCount({
          key: countKey,
          value: {
            total: summary.total,
            first: oldest.items[0]?.timestamp ?? null,
            last: newest.items[0]?.timestamp ?? null,
          },
        }),
      () => undefined,
    );

    return () => controller.abort();
  }, [countKey, query, window.from, window.to]);

  return {
    code: code && code.key === codeKey ? code.value : { kind: "reading" },
    count: count && count.key === countKey ? count.value : null,
    query,
  };
}
