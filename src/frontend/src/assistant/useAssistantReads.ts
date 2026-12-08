import { useEffect, useState } from "react";

import { loadRuleCatalog } from "../alerts/ruleCatalog";
import { api } from "../api/client";
import type { AssistantRelated } from "../api/types";
import { Limits } from "./entry";
import { assistantActions } from "./assistantStore";

/** What the panel reads from the server for a thing: its related things, or why they could not be read. */
export interface AssistantReads {
  /** The related things and fixes; null while they are read, or when there is no thing. */
  related: AssistantRelated | null;
  /** Why they could not be read; null when they could. */
  error: string | null;
}

/**
 * Reads a thing's limits and related things while the panel is open (ADR 0070): the limits go to the Assistant's
 * state, so the notes on the page read them too. Nothing is read while the panel is closed.
 *
 * @param thing - The thing's ID, or null for a page about no thing.
 * @param open - Whether the panel is open.
 * @returns The related things and any error.
 */
export function useAssistantReads(thing: string | null, open: boolean): AssistantReads {
  const [reads, setReads] = useState<{ for: string; related: AssistantRelated | null; error: string | null } | null>(
    null,
  );

  useEffect(() => {
    if (!open || thing === null) {
      return;
    }

    const abort = new AbortController();

    api
      .alertLimits(thing, abort.signal)
      .then((limits) => assistantActions.setLimits(new Limits(limits)))
      .catch(() => {
        // Without limits the readings say what they can without judging.
      });
    // Catalog rules bring their fix steps from the server, so the fixes wait for the catalog; the others' are here.
    Promise.all([api.assistantRelated(thing, abort.signal), loadRuleCatalog()])
      .then(([related]) => setReads({ for: thing, related, error: null }))
      .catch((error: unknown) => {
        if (!abort.signal.aborted) {
          setReads({ for: thing, related: null, error: error instanceof Error ? error.message : String(error) });
        }
      });

    return () => abort.abort();
  }, [thing, open]);

  // What was read for another thing is not this one's.
  return reads?.for === thing ? { related: reads.related, error: reads.error } : { related: null, error: null };
}
