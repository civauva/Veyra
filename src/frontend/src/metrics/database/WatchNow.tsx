import { useEffect, useState } from "react";

import { ApiError, api } from "../../api/client";
import type { SqlServerWatch } from "../../api/types";
import { useMayEdit } from "../../session/useMayEdit";
import { HelpTip } from "../../ui/HelpTip";
import { formatClockTime } from "../metricFormat";

/** How often the switch asks whether the server is watched, so a watch someone else starts or that ends shows. */
export const watchRefreshMilliseconds = 15_000;

/** Props for {@link WatchNow}. */
export interface WatchNowProps {
  /** The SQL Server's name, as its pages name it. */
  server: string;
  /** Called with whether the server is watched now, so the tab asks for reads faster while it is. */
  onWatching: (watching: boolean) => void;
}

/** Whether a watch still runs, by its end, so one that just ended stops counting before the next ask. */
function runs(watch: SqlServerWatch | null): boolean {
  return watch !== null && watch.watching && watch.until !== null && Date.parse(watch.until) > Date.now();
}

/**
 * The Watch now switch of a SQL Server's Live tab (ADR 0085): while on, the server's agent reads the live view every
 * few seconds instead of every 30, for 10 minutes, then by itself goes back. Only the live read runs more often, so
 * watching costs the server little; it is never extended without a click. Everyone sees a running watch; people with
 * Edit on Databases start, extend, and stop it. Nothing shows for a server no Veyra agent reads.
 */
export function WatchNow({ server, onWatching }: WatchNowProps) {
  const mayEdit = useMayEdit("databases");
  const [watch, setWatch] = useState<SqlServerWatch | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const watching = runs(watch);

  useEffect(() => {
    let stopped = false;
    const controller = new AbortController();

    async function load() {
      try {
        const found = await api.sqlServerWatch(server, controller.signal);

        if (!stopped) {
          setWatch(found);
          setError(null);
        }
      } catch (problem) {
        // 404: no Veyra agent reads the server, so it cannot be watched and the switch stays away.
        if (!stopped && problem instanceof ApiError && problem.status === 404) {
          setWatch(null);
        }
      }
    }

    void load();
    // A tab in the background does not ask, as the tab's own reads do not.
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "hidden") {
        void load();
      }
    }, watchRefreshMilliseconds);

    return () => {
      stopped = true;
      controller.abort();
      window.clearInterval(timer);
    };
  }, [server]);

  useEffect(() => {
    onWatching(watching);
  }, [watching, onWatching]);

  async function change(start: boolean) {
    setBusy(true);
    setError(null);

    try {
      setWatch(start ? await api.startSqlServerWatch(server) : await api.stopSqlServerWatch(server));
    } catch (problem) {
      setError(problem instanceof ApiError ? problem.message : "Veyra could not be reached.");
    } finally {
      setBusy(false);
    }
  }

  if (watch === null || (!watching && (!mayEdit || !watch.available))) {
    return null;
  }

  const help =
    `Watch now has ${server}'s agent read what runs every ${watch.intervalSeconds} seconds ` +
    "instead of its usual interval, " +
    `for ${watch.lengthMinutes} minutes, then go back by itself. ` +
    "Only this read runs more often, a light query of SQL Server's own views. Starting and ending a watch " +
    "restart the agent's reader, which picks up where it was and leaves its slow reads for later. " +
    "It starts with the agent's next check-in, within 30 seconds. Everyone on this tab sees the watch.";

  return (
    <div className={`live-watch ${watching ? "on" : ""}`} role="group" aria-label="Watch now">
      {watching && watch.until ? (
        <p className="live-watch-state" role="status">
          <i aria-hidden="true" />
          Watching · every {watch.intervalSeconds} s
          <small>
            {" "}
            · until {formatClockTime(watch.until)}
            {watch.startedBy && ` · started by ${watch.startedBy}`}
          </small>
        </p>
      ) : (
        <p className="live-watch-state">
          <small>
            Watch now reads every {watch.intervalSeconds} s for {watch.lengthMinutes} min
          </small>
        </p>
      )}
      {mayEdit && (
        <span className="live-watch-actions">
          <button
            type="button"
            className={watching ? "button small" : "button small primary"}
            disabled={busy}
            onClick={() => void change(true)}
          >
            {watching ? "Keep watching" : "Watch now"}
          </button>
          {watching && (
            <button type="button" className="button small quiet" disabled={busy} onClick={() => void change(false)}>
              Stop
            </button>
          )}
        </span>
      )}
      <HelpTip label="Watch now">{help}</HelpTip>
      {error && (
        <p className="metrics-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
