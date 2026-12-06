import { Link, useSearchParams } from "react-router";

import { api } from "../api/client";
import { useShell } from "../app/shellContext";
import { useMetricData } from "../metrics/useMetricData";
import { carryTime } from "../time/carryTime";
import { checkPath, sinceWords, stateLabels, stateTones, targetWords, uptimeWords } from "../uptime/uptimeWords";
import { OverviewPanel } from "./OverviewPanel";
import { useFitRows } from "./useFitRows";
import "./uptimeTile.css";

/** The window outside a shell, as in a component test: the last 24 hours. */
function outsideWindow(): { from: string; to: string } {
  return { from: new Date(Date.now() - 86_400_000).toISOString(), to: new Date().toISOString() };
}

/** Props for {@link UptimeTile}. */
export interface UptimeTileProps {
  /** What the board reads now: the range and the environment, so a change reads the checks again. */
  reading: string;
}

/**
 * The Uptime tile of the Overview (ADR 0049): how many checks are down, waiting, up, and paused, then the checks
 * themselves, down first, as many as fit. It reads the checks from their own endpoint, so it shows only to people whose
 * teams open the Uptime area (ADR 0047), and each row opens its check, keeping the time range.
 *
 * @param props - What the board reads now.
 * @returns The tile.
 */
export function UptimeTile({ reading }: UptimeTileProps) {
  const { status, time } = useShell();
  const environment = status.environment;
  const fit = useFitRows("li", 6);
  const { data, error } = useMetricData(`overview-uptime-${reading}`, (signal) =>
    api.uptimeChecks({ ...(time ? time.window() : outsideWindow()), environment, state: null, q: "" }, signal),
  );
  const [params] = useSearchParams();
  const shown = data?.checks.slice(0, fit.rows) ?? [];

  return (
    <OverviewPanel
      title="Uptime checks"
      to="/checks"
      help="The sites, ports, names, hosts, and Windows services Veyra checks, down first, with their uptime over the time range. A check that is down has an open alert."
      meta={data ? (data.down > 0 ? `${data.down} down` : `${data.up} up`) : undefined}
      foot={<Link to={carryTime("/checks", params)}>All uptime checks →</Link>}
      flush
      bodyRef={fit.box}
    >
      {data && (
        <div className="ov-up">
          <dl className="ov-up-counts">
            {(["down", "waiting", "up", "paused"] as const).map((state) => (
              <div key={state} className={`ov-up-count ${stateTones[state]}`}>
                <dt>{stateLabels[state]}</dt>
                <dd>{data[state]}</dd>
              </div>
            ))}
          </dl>
          {data.checks.length === 0 ? (
            <p className="ov-up-empty" data-panel-empty>
              No uptime checks yet. Add one on the Uptime screen.
            </p>
          ) : (
            <ul className="ov-up-list">
              {shown.map((check) => (
                <li key={check.id} className={stateTones[check.state]}>
                  <Link to={carryTime(checkPath(check.id), params)}>
                    <span className="ov-up-dot" aria-hidden="true" />
                    <span className="ov-up-name">
                      <strong>{check.name}</strong>
                      <small>
                        {check.state === "down"
                          ? `D${sinceWords(check).slice(1)}`
                          : `${stateLabels[check.state]} · ${targetWords(check)}`}
                      </small>
                    </span>
                    <span className="ov-up-figure">{uptimeWords(check.uptime)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {error && !data && (
        <p className="ov-up-empty" role="alert">
          Could not read the checks: {error}
        </p>
      )}
    </OverviewPanel>
  );
}
