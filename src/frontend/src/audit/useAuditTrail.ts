import { useCallback, useEffect, useState } from "react";

import { api } from "../api/client";
import type { AuditCheck, AuditRecord } from "../api/types";
import { useShell } from "../app/shellContext";

/** The filters of the audit trail, applied on the server (ADR 0041). */
export interface AuditFilters {
  /** Only this actor. */
  actor: string;
  /** Only this action; ending in `*`, every action that starts so. */
  action: string;
  /** Only targets that contain this text. */
  target: string;
  /** Only this application. */
  service: string;
}

/** No filter. */
export const noFilters: AuditFilters = { actor: "", action: "", target: "", service: "" };

/** What {@link useAuditTrail} gives the screen. */
export interface AuditTrail {
  /** The records read so far, newest first; null before the first answer. */
  records: AuditRecord[] | null;
  /** Whether older records remain. */
  more: boolean;
  /** The latest check of the chain, or null before the first. */
  check: AuditCheck | null;
  /** Why the latest read failed, or null. */
  error: string | null;
  /** The filters and the window as query parameters, for the export. */
  params: URLSearchParams;
  /** Reads the next, older page. */
  loadMore: () => void;
  /** Takes a new check, as after Check now. */
  setCheck: (check: AuditCheck) => void;
}

/** The window outside a shell: the last 7 days. */
function ownWindow(): { from: string; to: string } {
  const now = Date.now();

  return { from: new Date(now - 7 * 86_400_000).toISOString(), to: new Date(now).toISOString() };
}

/** The filters and window as the server takes them, leaving out empty filters. */
function paramsOf(filters: AuditFilters, window: { from: string; to: string }): URLSearchParams {
  const params = new URLSearchParams({ from: window.from, to: window.to });

  for (const [key, value] of Object.entries(filters)) {
    if (value.trim()) {
      params.set(key, value.trim());
    }
  }

  return params;
}

/**
 * The audit trail in the shell's time range under some filters, read on the server (VEY-100, ADR 0041). It reads when
 * the range or the filters change and never on a timer: every read is recorded in the trail itself.
 *
 * @param filters - The filters, as applied.
 * @returns The records, the check, and the next page.
 */
export function useAuditTrail(filters: AuditFilters): AuditTrail {
  const { time } = useShell();
  const choice = time?.choice;
  const range = choice ? `${choice.preset ?? ""}#${choice.from ?? ""}#${choice.to ?? ""}` : "7d";
  const [records, setRecords] = useState<AuditRecord[] | null>(null);
  const [next, setNext] = useState<number | null>(null);
  const [check, setCheck] = useState<AuditCheck | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [params, setParams] = useState(() => paramsOf(filters, time?.window() ?? ownWindow()));

  useEffect(() => {
    const asked = paramsOf(filters, time?.window() ?? ownWindow());
    const controller = new AbortController();

    api.auditRecords(asked, controller.signal).then(
      (page) => {
        // The export takes the filter of the records on the screen.
        setParams(asked);
        setRecords(page.records);
        setNext(page.next);
        setCheck(page.check);
        setError(null);
      },
      (failure: unknown) => {
        if (!controller.signal.aborted) {
          setError(failure instanceof Error ? failure.message : String(failure));
        }
      },
    );

    return () => controller.abort();
    // The window is read again when the range changes; its function changes on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range, filters]);

  const loadMore = useCallback(() => {
    if (next === null) {
      return;
    }

    const asked = new URLSearchParams(params);
    asked.set("before", String(next));
    api.auditRecords(asked).then(
      (page) => {
        setRecords((shown) => [...(shown ?? []), ...page.records]);
        setNext(page.next);
      },
      (failure: unknown) => setError(failure instanceof Error ? failure.message : String(failure)),
    );
  }, [next, params]);

  return { records, more: next !== null, check, error, params, loadMore, setCheck };
}
