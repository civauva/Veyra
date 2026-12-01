import { useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";

import { api } from "../api/client";
import type { ChartLine, UptimeCheck, UptimeCheckDetail } from "../api/types";
import { useTimeInBar } from "../app/shellContext";
import { rulePath } from "../alerts/rulePath";
import { formatClockTime } from "../metrics/metricFormat";
import { LineChart } from "../metrics/LineChart";
import { rangeOf, withRange } from "../metrics/metricRange";
import { RangePicker } from "../metrics/RangePicker";
import { useMayEdit } from "../session/useMayEdit";
import { carryTime } from "../time/carryTime";
import { HelpTip } from "../ui/HelpTip";
import { ScreenBar } from "../ui/ScreenBar";
import { useViewMode } from "../ui/ViewToggle";
import { CheckEditor } from "./CheckEditor";
import {
  certificateWords,
  intervalWords,
  kindLabels,
  msWords,
  sinceWords,
  spanWords,
  stateLabels,
  stateTones,
  targetWords,
  uptimeWords,
  watchesPath,
} from "./uptimeWords";
import { useCheckOutages, useCheckResults, useUptimeCheck } from "./useUptime";
import "./uptime.css";

/** How to fix a check that is down, by its kind. */
const fixes: Record<UptimeCheck["kind"], string[]> = {
  http: [
    "Open the address in a browser from where Veyra runs, and see what it answers.",
    "A 5xx status is the site's own error: look at its logs and traces in Veyra around the time it went down.",
    "No answer at all means the site, its proxy, or the network between is down, or a firewall turns Veyra away.",
  ],
  tcp: [
    "Check that the service listens on that port and that the host is up.",
    "A refused connection means nothing listens there; no answer means a firewall or the network drops it.",
  ],
  dns: [
    "Look up the name from Veyra's server, and from where its users are.",
    "A name that no longer resolves was removed or its zone expired; a new address means its record changed.",
  ],
  ping: [
    "Check that the host is up and that the network to it works.",
    "Many hosts and firewalls drop ICMP: a TCP check of a port the host serves may tell more.",
  ],
  "windows-service": [
    "Open Services on the host, or run Get-Service with its name, and start it again.",
    "Look at the host's System event log around the time it stopped: the Service Control Manager says why.",
    "A service that keeps ending unexpectedly needs its recovery options and its own logs looked at.",
  ],
};

/** The response time as a chart line: the average of each step's runs that answered. */
function responseLine(details: UptimeCheckDetail): ChartLine {
  const points = details.responseTimes.map((step) => ({ at: step.at, value: step.ms }));
  const latest = [...points].reverse().find((point) => point.value !== null)?.value ?? null;

  return { label: "response", latest, points };
}

/**
 * One uptime check (ADR 0049): its state and since when, its uptime and response time over the time range, and, when
 * it is down, what it found and how to fix it. The Advanced view adds its outages, its recent runs, and its settings.
 * Editors change, pause, resume, or delete it from here.
 */
export function CheckScreen() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const [viewMode] = useViewMode();
  const [params, setParams] = useSearchParams();
  const timeInBar = useTimeInBar();
  const { details, notFound, error, reload } = useUptimeCheck(id);
  const advanced = viewMode === "advanced";
  const outages = useCheckOutages(id, advanced);
  const results = useCheckResults(id, advanced);
  const mayEdit = useMayEdit("uptime");
  const [editing, setEditing] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const range = !timeInBar && (
    <RangePicker
      value={rangeOf(params)}
      onChange={(next) => setParams((current) => withRange(current, next), { replace: true })}
    />
  );

  // The "down for" words move on between refreshes.
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 15_000);

    return () => window.clearInterval(timer);
  }, []);

  if (notFound) {
    return (
      <main className="upt" data-view={viewMode}>
        <ScreenBar trail={[{ label: "Uptime checks", to: carryTime("/uptime", params) }, { label: "Not found" }]} />
        <p className="up-empty">Veyra knows no such check, or your teams do not see it.</p>
      </main>
    );
  }

  const check = details?.check ?? null;
  const tone = check ? stateTones[check.state] : "quiet";
  const certificate = check ? certificateWords(check.certificateExpiresAt, now) : null;

  async function setRunning(running: boolean) {
    if (!check) {
      return;
    }

    await api.updateCheck(check.id, {
      environment: check.environment,
      name: check.name,
      kind: check.kind,
      target: check.target,
      service: check.service,
      expectStatus: check.expectStatus,
      keyword: check.keyword,
      expectAddress: check.expectAddress,
      intervalSeconds: check.intervalSeconds,
      timeoutSeconds: check.timeoutSeconds,
      failuresToDown: check.failuresToDown,
      enabled: running,
      onMap: check.onMap,
      watches: check.watches,
    });
    reload();
  }

  return (
    <main className="upt" data-view={viewMode}>
      <ScreenBar
        trail={[{ label: "Uptime checks", to: carryTime("/uptime", params) }, { label: check?.name ?? "Check" }]}
        view
      >
        {range}
      </ScreenBar>

      {error && (
        <p className="up-error" role="alert">
          Could not refresh: {error}
        </p>
      )}

      {check === null || details === null ? (
        <p className="up-empty">Reading the check…</p>
      ) : (
        <>
          <header className={`up-title ${tone}`}>
            <span className={`up-pill big ${tone}`}>{stateLabels[check.state]}</span>
            <div>
              <h1>{check.name}</h1>
              <p>
                {kindLabels[check.kind]} · <span className="up-mono">{targetWords(check)}</span> ·{" "}
                {sinceWords(check, now)}
              </p>
              {check.watches && (
                <p>
                  Watches the {check.watches.kind}{" "}
                  <Link to={carryTime(watchesPath(check.watches, check.environment), params)}>
                    {check.watches.name}
                  </Link>
                </p>
              )}
            </div>
            {mayEdit && (
              <div className="up-title-actions">
                <button type="button" className="button" onClick={() => void setRunning(!check.enabled)}>
                  {check.enabled ? "Pause" : "Resume"}
                </button>
                <button type="button" className="button primary" onClick={() => setEditing(true)}>
                  Change
                </button>
              </div>
            )}
          </header>

          {check.state === "down" && (
            <section className="up-needs" aria-label="What needs you" id="fix">
              <h2>What needs you</h2>
              <p>
                <strong>{check.lastDetail ?? "The check failed."}</strong> It has failed {check.failures} times in a
                row, the last {check.lastRunAt ? formatClockTime(check.lastRunAt) : "just now"}.
              </p>
              <ol>
                {fixes[check.kind].map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
              <Link to={carryTime(rulePath("uptime-down", { kind: "check", name: check.name }), params)}>
                What the uptime rule means
              </Link>
            </section>
          )}

          <section className="up-figures" aria-label="Figures">
            <article className={`up-figure ${tone}`}>
              <header>
                <h2>State</h2>
                <HelpTip label="State">
                  Up when the last run answered as expected; down after as many failures in a row as the check allows,
                  or when its Windows service stopped.
                </HelpTip>
              </header>
              <p className="up-figure-value">{stateLabels[check.state]}</p>
              <small>{sinceWords(check, now)}</small>
            </article>
            <article className="up-figure">
              <header>
                <h2>Uptime</h2>
                <HelpTip label="Uptime">
                  The share of the time range the check was not down, counted from when it was added.
                </HelpTip>
              </header>
              <p className="up-figure-value">{uptimeWords(check.uptime)}</p>
              <small>{details.outages === 1 ? "1 outage" : `${details.outages} outages`} in the range</small>
            </article>
            <article className="up-figure">
              <header>
                <h2>Response</h2>
                <HelpTip label="Response">
                  How long the target took to answer on the last run that answered: the connection, the secure
                  handshake, and the answer, as a first visitor would wait.
                </HelpTip>
              </header>
              <p className="up-figure-value">{msWords(check.lastMs)}</p>
              <small>{intervalWords(check)}</small>
            </article>
            {certificate ? (
              <article className={`up-figure ${certificate.tone}`}>
                <header>
                  <h2>Certificate</h2>
                  <HelpTip label="Certificate">
                    When the server&apos;s certificate expires. The Certificate expiry rule raises a caution 14 days
                    before and a warning 3 days before.
                  </HelpTip>
                </header>
                <p className="up-figure-value">{certificate.text}</p>
                <small>
                  {check.certificateExpiresAt ? new Date(check.certificateExpiresAt).toLocaleDateString() : ""}
                </small>
              </article>
            ) : (
              <article className="up-figure">
                <header>
                  <h2>Last run</h2>
                  <HelpTip label="Last run">When the check last ran, or when the service last sent an event.</HelpTip>
                </header>
                <p className="up-figure-value">{check.lastRunAt ? formatClockTime(check.lastRunAt) : "—"}</p>
                <small>{check.lastDetail ?? "nothing to add"}</small>
              </article>
            )}
          </section>

          {check.kind !== "windows-service" && (
            <section className="up-card" aria-label="Response time">
              <header>
                <h2>Response time</h2>
                <HelpTip label="Response time">
                  The average time the target took to answer in each step of the range. A gap is a step whose runs all
                  failed, or one without runs. Point at the chart, or use the arrow keys, to read a step.
                </HelpTip>
              </header>
              <LineChart
                title={`Response time of ${check.name}`}
                series={[{ line: responseLine(details), color: "var(--accent)", name: "Response", filled: true }]}
                format={(value) => msWords(value)}
              />
            </section>
          )}

          <section className="up-card advanced-only" aria-label="Outages">
            <header>
              <h2>Outages</h2>
              <HelpTip label="Outages">
                The times the check was down in the range, newest first, with what the run that made it down found.
              </HelpTip>
            </header>
            {outages === null ? (
              <p className="up-empty">Reading the outages…</p>
            ) : outages.length === 0 ? (
              <p className="up-empty">No outage in the range.</p>
            ) : (
              <div className="up-table-scroll">
                <table className="up-table">
                  <thead>
                    <tr>
                      <th scope="col">Went down</th>
                      <th scope="col">Back up</th>
                      <th scope="col">For</th>
                      <th scope="col">Why</th>
                    </tr>
                  </thead>
                  <tbody>
                    {outages.map((outage) => (
                      <tr key={outage.startedAt} className={outage.endedAt ? "" : "bad"}>
                        <td>{formatClockTime(outage.startedAt)}</td>
                        <td>{outage.endedAt ? formatClockTime(outage.endedAt) : "still down"}</td>
                        <td>{spanWords(outage.seconds * 1000)}</td>
                        <td>{outage.detail ?? "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="up-card advanced-only" aria-label="Recent runs">
            <header>
              <h2>{check.kind === "windows-service" ? "Service events" : "Recent runs"}</h2>
              <HelpTip label="Recent runs">
                Each run of the check, or each change the service&apos;s agent sent, newest first. Results are kept 30
                days, a setting.
              </HelpTip>
            </header>
            {results.results === null ? (
              <p className="up-empty">Reading the runs…</p>
            ) : results.results.length === 0 ? (
              <p className="up-empty">No run yet.</p>
            ) : (
              <>
                <div className="up-table-scroll">
                  <table className="up-table">
                    <thead>
                      <tr>
                        <th scope="col">When</th>
                        <th scope="col">Result</th>
                        <th scope="col">Took</th>
                        <th scope="col">Said</th>
                      </tr>
                    </thead>
                    <tbody>
                      {results.results.map((result) => (
                        <tr key={result.at} className={result.ok ? "" : "bad"}>
                          <td>{formatClockTime(result.at)}</td>
                          <td>{result.ok ? "Up" : "Failed"}</td>
                          <td>{msWords(result.ms)}</td>
                          <td>{result.detail ?? "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {results.more && (
                  <button type="button" className="button small" onClick={results.loadMore}>
                    Older runs
                  </button>
                )}
              </>
            )}
          </section>

          <section className="up-card advanced-only" aria-label="Settings">
            <header>
              <h2>Settings</h2>
              <HelpTip label="Settings">
                What the check checks, what counts as up, and who added and changed it.
              </HelpTip>
            </header>
            <dl className="up-facts">
              <dt>Environment</dt>
              <dd>{check.environment}</dd>
              <dt>Runs</dt>
              <dd>{intervalWords(check)}</dd>
              {check.kind !== "windows-service" && (
                <>
                  <dt>Timeout</dt>
                  <dd>{check.timeoutSeconds} s</dd>
                  <dt>Down after</dt>
                  <dd>{check.failuresToDown === 1 ? "1 failure" : `${check.failuresToDown} failures in a row`}</dd>
                </>
              )}
              {check.expectStatus && (
                <>
                  <dt>Up for statuses</dt>
                  <dd className="up-mono">{check.expectStatus}</dd>
                </>
              )}
              {check.keyword && (
                <>
                  <dt>Page must hold</dt>
                  <dd>{check.keyword}</dd>
                </>
              )}
              {check.expectAddress && (
                <>
                  <dt>Resolves to</dt>
                  <dd className="up-mono">{check.expectAddress}</dd>
                </>
              )}
              <dt>Added</dt>
              <dd>
                {new Date(check.createdAt).toLocaleDateString()} by {check.createdBy}
              </dd>
              <dt>Changed</dt>
              <dd>
                {new Date(check.updatedAt).toLocaleDateString()} by {check.updatedBy}
              </dd>
            </dl>
          </section>
        </>
      )}

      {editing && check && (
        <CheckEditor
          check={check}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            reload();
          }}
          onDeleted={() => navigate(carryTime("/uptime", params))}
        />
      )}
    </main>
  );
}
