import { Link, useSearchParams } from "react-router";

import type { CheckWatches } from "../api/types";
import { useMayEdit } from "../session/useMayEdit";
import { useMayView } from "../session/useMayView";
import { HelpTip } from "../ui/HelpTip";
import { CheckRow } from "./CheckRow";
import { useWatchingChecks } from "./useUptime";
import { watchesWords } from "./uptimeWords";
import "./uptime.css";

/** Props for {@link WatchingChecks}. */
export interface WatchingChecksProps {
  /** The service or host whose page this is. */
  watches: CheckWatches;
  /** The page's environment; null for every one the person sees. */
  environment: string | null;
}

/**
 * The uptime checks that watch a service or a host, on that service's or host's page (VEY-150): each with its state,
 * uptime, and response, opening its check. With none, Editors are offered a check already watching it. People whose
 * teams do not open the Uptime area see nothing, and nothing is asked for.
 *
 * @param props - The service or host, and the page's environment.
 * @returns The panel, or nothing for people without the Uptime area.
 */
export function WatchingChecks({ watches, environment }: WatchingChecksProps) {
  return useMayView("uptime") ? <WatchingChecksPanel watches={watches} environment={environment} /> : null;
}

/**
 * The panel itself, for people who may see the checks.
 *
 * @param props - The service or host, and the page's environment.
 * @returns The panel.
 */
function WatchingChecksPanel({ watches, environment }: WatchingChecksProps) {
  const [params] = useSearchParams();
  const { list, error } = useWatchingChecks(watches, environment);
  const mayEdit = useMayEdit("uptime");
  const add = `/uptime?${new URLSearchParams({ add: `${watches.kind}:${watches.name}` }).toString()}`;

  return (
    <section className="up-list" aria-label="Uptime checks">
      <header>
        <h2>Uptime checks</h2>
        <HelpTip label="Uptime checks">
          The checks Veyra runs against {watchesWords(watches)}, from outside it: a web address, a port, a name, a ping,
          or a Windows service on the host. A check that goes down raises its own alert. A check names what it watches
          when it is added or changed.
        </HelpTip>
      </header>
      {error && (
        <p className="up-error" role="alert">
          Could not refresh: {error}
        </p>
      )}
      {list === null ? (
        <p className="up-empty">Reading the checks…</p>
      ) : list.checks.length === 0 ? (
        <div className="up-empty">
          <p>No uptime check watches {watchesWords(watches)}.</p>
          {mayEdit && (
            <Link className="button" to={add}>
              Add a check
            </Link>
          )}
        </div>
      ) : (
        <ul>
          {list.checks.map((check) => (
            <CheckRow key={check.id} check={check} params={params} showWatches={false} />
          ))}
        </ul>
      )}
    </section>
  );
}
