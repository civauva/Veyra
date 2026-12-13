import { useEffect, useState } from "react";

import { api } from "../api/client";
import type { Headline } from "../api/types";

/** How often the headline is read again while the Overview is open. */
const refreshMs = 30_000;

/** How long the Overview must stay open before it counts as a look, so a glance does not wipe what changed. */
export const lookAfterMs = 30_000;

/** What {@link useHeadline} answers. */
export interface HeadlineState {
  /** The headline; null until it is first read. */
  headline: Headline | null;
  /** Why it could not be read; null when it was. */
  error: string | null;
  /** Reads it again now, as after taking a problem. */
  refresh: () => void;
  /** Whether a first answer came, a headline or an error: until then the page below it waits, so nothing moves. */
  answered: boolean;
}

/**
 * The opening of the Overview (ADR 0081), read for the person and the view, again every 30 seconds while the page is
 * visible. The changes start at the person's last look, read once as the page opens. On the Overview, once the
 * headline has been shown in a visible page for half a minute, the look is marked, so the next visit starts from here;
 * a page that never showed it, or sat hidden, keeps the last look.
 *
 * @param environment - The environment; every one the person sees when null.
 * @param view - Simple or Advanced: Advanced adds the timeline and more of what is coming.
 * @param marksLook - Whether this page counts as a look: the Overview, whose timeline it is; not the City.
 * @returns The headline, any error, and a way to read it again.
 */
export function useHeadline(environment: string | null, view: "simple" | "advanced", marksLook = false): HeadlineState {
  // undefined while the last look is being read; null once read and the person never looked.
  const [since, setSince] = useState<string | null | undefined>(undefined);
  const [read, setRead] = useState<{ for: string; headline: Headline } | null>(null);
  const [failed, setFailed] = useState<{ for: string; error: string } | null>(null);
  const [tick, setTick] = useState(0);
  const key = `${environment ?? ""}|${view}`;

  useEffect(() => {
    const abort = new AbortController();

    api
      .overviewSeen(abort.signal)
      .then((seen) => setSince(seen.seenAt))
      .catch(() => {
        if (!abort.signal.aborted) {
          // Without the last look the changes cover the last day, as for someone who never looked.
          setSince(null);
        }
      });

    return () => abort.abort();
  }, []);

  const shown = read !== null;

  useEffect(() => {
    if (!marksLook || !shown) {
      return undefined;
    }

    let mark = 0;

    // A look counts once the headline stayed in sight; leaving sooner, or a hidden tab, keeps the last one.
    const wait = () => {
      mark = window.setTimeout(() => {
        if (document.visibilityState === "hidden") {
          wait();

          return;
        }

        api.markOverviewSeen().catch(() => {
          // The next visit then counts from the look before: nothing is lost.
        });
      }, lookAfterMs);
    };

    wait();

    return () => window.clearTimeout(mark);
  }, [marksLook, shown]);

  useEffect(() => {
    if (since === undefined) {
      return undefined;
    }

    const abort = new AbortController();
    const again = window.setTimeout(() => setTick((value) => value + 1), refreshMs);

    // A hidden tab reads nothing; it reads again on the next tick after it shows.
    if (tick > 0 && document.visibilityState === "hidden") {
      return () => window.clearTimeout(again);
    }

    api
      .overviewHeadline({ environment, since, view }, abort.signal)
      .then((headline) => {
        setRead({ for: key, headline });
        setFailed(null);
      })
      .catch((reason: unknown) => {
        if (!abort.signal.aborted) {
          setFailed({ for: key, error: reason instanceof Error ? reason.message : String(reason) });
        }
      });

    return () => {
      abort.abort();
      window.clearTimeout(again);
    };
  }, [environment, since, view, key, tick]);

  return {
    // A headline read for another environment or view is not this one's.
    headline: read?.for === key ? read.headline : null,
    // An error of another environment or view is not this one's either.
    error: failed?.for === key ? failed.error : null,
    refresh: () => setTick((value) => value + 1),
    answered: read !== null || failed !== null,
  };
}
