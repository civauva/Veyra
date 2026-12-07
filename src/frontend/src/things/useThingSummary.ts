import { useEffect, useState } from "react";

import { api } from "../api/client";
import type { HomeSnapshot, ThingSummary } from "../api/types";

/**
 * A thing's summary for its page (ADR 0058): its state, and its areas with theirs. Read again when the thing, its
 * environment, or the open alerts change in the shell's live snapshot.
 *
 * @param kind - The kind, as the address says it: `service`, `host`, `database`.
 * @param name - The thing's name; for a database server, its engine and server.
 * @param environment - Its environment; null for none.
 * @param alerts - The open alerts' counts from the live snapshot; null before it arrives.
 * @returns The summary; null until read, and when it could not be, so the page still offers its areas.
 */
export function useThingSummary(
  kind: string,
  name: string,
  environment: string | null,
  alerts: HomeSnapshot["counts"] | null = null,
): ThingSummary | null {
  const [summary, setSummary] = useState<{ for: string; read: ThingSummary } | null>(null);
  const which = `${kind}|${environment ?? ""}|${name}`;
  const key = alerts ? `${alerts.critical}|${alerts.warning}` : "";

  useEffect(() => {
    const abort = new AbortController();

    api
      .thingSummary(kind, name, environment, abort.signal)
      .then((read) => setSummary({ for: which, read }))
      .catch(() => {
        // The strip is a guide: without states it still opens every area.
      });

    return () => abort.abort();
  }, [kind, name, environment, which, key]);

  // A summary read for another thing is not this one's.
  return summary?.for === which ? summary.read : null;
}
