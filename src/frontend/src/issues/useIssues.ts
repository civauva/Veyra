import { useCallback, useEffect, useState } from "react";

import { api } from "../api/client";
import type { IssueDetails, IssueItem, IssueState, LogEntry } from "../api/types";
import { useRefreshEvery, useShell } from "../app/shellContext";
import { mayReach } from "../session/access";
import { useSession } from "../session/useSession";

/** How often issues are read again outside a shell. */
const ownRefresh = 30_000;

/** The window outside a shell: the last 24 hours. */
function ownWindow(): { from: string; to: string } {
  const now = Date.now();

  return { from: new Date(now - 86_400_000).toISOString(), to: new Date(now).toISOString() };
}

/** The message of anything thrown. */
function messageOf(failure: unknown): string {
  return failure instanceof Error ? failure.message : String(failure);
}

/**
 * The shell's window and a counter that moves on its refresh, so a screen reads again on every tick (ADR 0022).
 *
 * @returns The window to read, a key that changes with the range, and the tick.
 */
function useWindowTick(): { window: () => { from: string; to: string }; range: string; tick: number } {
  const { time } = useShell();
  const refreshMs = useRefreshEvery(ownRefresh);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (refreshMs === null) {
      return undefined;
    }

    const timer = window.setInterval(() => setTick((count) => count + 1), refreshMs);

    return () => window.clearInterval(timer);
  }, [refreshMs]);

  const choice = time?.choice;
  const range = choice ? `${choice.preset ?? ""}#${choice.from ?? ""}#${choice.to ?? ""}` : "24h";

  return { window: () => time?.window() ?? ownWindow(), range, tick };
}

/** What {@link useIssues} gives a screen. */
export interface IssueList {
  /** The issues, those with the most errors in the window first; null before the first answer. */
  items: IssueItem[] | null;
  /** Why the latest read failed, or null. */
  error: string | null;
}

/**
 * The issues of a state seen in the shell's time range (VEY-98, ADR 0036), read again on its refresh. The server
 * groups, counts, filters, and orders them.
 *
 * @param state - Which issues.
 * @param environment - The environment of the top bar, or null for all.
 * @returns The issues.
 */
export function useIssues(state: IssueState | "all", environment: string | null): IssueList {
  const { window: windowNow, range, tick } = useWindowTick();
  const key = `${state}#${environment ?? ""}#${range}`;
  const [answer, setAnswer] = useState<{ key: string; items: IssueItem[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();

    api.issues({ state, environment, window: windowNow() }, controller.signal).then(
      (items) => {
        if (!controller.signal.aborted) {
          setAnswer({ key, items });
          setError(null);
        }
      },
      (failure: unknown) => {
        if (!controller.signal.aborted) {
          setError(messageOf(failure));
        }
      },
    );

    return () => controller.abort();
    // The window is read on each run; the range and the tick say when to run.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, state, environment, tick]);

  return { items: answer?.key === key ? answer.items : null, error };
}

/** What {@link useIssue} gives a screen. */
export interface IssueView {
  /** The issue's page, or null while it is read. */
  details: IssueDetails | null;
  /** The window the issue was read over, which its trend divides into equal parts; null while it is read. */
  window: { from: string; to: string } | null;
  /** Whether no issue has the ID. */
  notFound: boolean;
  /** Why the latest read or change failed, or null. */
  error: string | null;
  /** Whether a change is on its way. */
  saving: boolean;
  /** Resolves, ignores, or reopens the issue, then reads it again. */
  change(action: "resolve" | "ignore" | "reopen"): void;
}

/**
 * One issue with its figures of the shell's time range, its routes, and the log query of its errors (VEY-98).
 *
 * @param id - The issue's ID.
 * @returns The issue and the way to change it.
 */
export function useIssue(id: number): IssueView {
  const { window: windowNow, range, tick } = useWindowTick();
  const [moved, setMoved] = useState(0);
  const key = `${id}#${range}`;
  const [answer, setAnswer] = useState<{
    key: string;
    details: IssueDetails | null;
    window: { from: string; to: string } | null;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const controller = new AbortController();

    const over = windowNow();

    api.issue(id, over, controller.signal).then(
      (details) => {
        if (!controller.signal.aborted) {
          setAnswer({ key, details, window: over });
          setError(null);
        }
      },
      (failure: unknown) => {
        if (controller.signal.aborted) {
          return;
        }

        if (failure instanceof Error && "status" in failure && failure.status === 404) {
          setAnswer({ key, details: null, window: null });
        } else {
          setError(messageOf(failure));
        }
      },
    );

    return () => controller.abort();
    // The window is read on each run; the range, the tick, and a change say when to run.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, id, tick, moved]);

  const change = useCallback(
    (action: "resolve" | "ignore" | "reopen") => {
      setSaving(true);
      api.changeIssue(id, action).then(
        () => {
          setSaving(false);
          setMoved((count) => count + 1);
        },
        (failure: unknown) => {
          setSaving(false);
          setError(messageOf(failure));
        },
      );
    },
    [id],
  );

  const current = answer?.key === key ? answer : null;

  return {
    details: current?.details ?? null,
    window: current?.window ?? null,
    notFound: current !== null && current.details === null,
    error,
    saving,
    change,
  };
}

/**
 * Whether the signed-in person may resolve, ignore, and reopen issues: Editors and Admins, where their teams give
 * Issues Edit (ADR 0036, ADR 0047).
 *
 * @returns True for an Editor or an Admin.
 */
export function useMayChangeIssues(): boolean {
  const { state } = useSession();

  return state.status === "signedIn" && mayReach(state.session, "issues", "edit");
}

/**
 * An issue's title: its exception type without the namespace, and its message.
 *
 * @param issue - The issue.
 * @returns Such as "TimeoutException: The PSP did not answer within <n> ms".
 */
export function issueTitle(issue: IssueItem): string {
  const type = issue.type.split(".").at(-1) ?? issue.type;

  return issue.message ? `${type}: ${issue.message}` : type;
}

/**
 * The latest errors of an issue in the window (VEY-98): a log search with the issue's query, newest first, so its page
 * shows the stack trace of the latest one and the records around it.
 *
 * @param query - The issue's log query, or null while the issue is read.
 * @param limit - The most records.
 * @returns The records, or null while they are read.
 */
export function useIssueRecords(query: string | null, limit = 10): LogEntry[] | null {
  const { window: windowNow, range, tick } = useWindowTick();
  const key = `${query ?? ""}#${range}`;
  const [answer, setAnswer] = useState<{ key: string; items: LogEntry[] } | null>(null);

  useEffect(() => {
    if (!query) {
      return undefined;
    }

    const controller = new AbortController();
    const window = windowNow();
    const params = new URLSearchParams({ q: query, from: window.from, to: window.to, limit: String(limit) });

    api.searchLogs(params, controller.signal).then(
      (page) => {
        if (!controller.signal.aborted) {
          setAnswer({ key, items: page.items });
        }
      },
      () => undefined,
    );

    return () => controller.abort();
    // The window is read on each run; the query, the range, and the tick say when to run.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, query, limit, tick]);

  return answer?.key === key ? answer.items : null;
}
