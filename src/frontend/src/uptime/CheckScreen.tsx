import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";

import { api } from "../api/client";
import { useAssistantPage } from "../assistant";
import type { CheckOutage, CheckResult, UptimeCheck, UptimeCheckDetail } from "../api/types";
import { useShell, useTimeInBar } from "../app/shellContext";
import { OwnPageOnly, PageRoot, usePageParams } from "../ui/embedded";
import { ThingHero, type HeroTone } from "../things/ThingHero";
import { AreaStrip, keepView, openArea, ThingLine, type AreaChoice } from "../things/ThingParts";
import { ThingAdvice } from "../advice/ThingAdvice";
import { useThingSummary } from "../things/useThingSummary";
import { rulePath } from "../alerts/rulePath";
import { formatClockTime } from "../metrics/metricFormat";
import { rangeOf, withRange } from "../metrics/metricRange";
import { RangePicker } from "../metrics/RangePicker";
import { useMayEdit } from "../session/useMayEdit";
import { carryTime } from "../time/carryTime";
import { HelpTip } from "../ui/HelpTip";
import { DataTable, TimeChart, type TableColumn, type TimeSeries } from "../ui/instruments";
import { ScreenBar } from "../ui/ScreenBar";
import { useViewMode } from "../ui/ViewToggle";
import { CheckEditor } from "./CheckEditor";
import { checkAssistant } from "./CheckScreen.assistant";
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
  type CheckTone,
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

/** The response time as a time chart's series: the average of each step's runs that answered. */
function responseSeries(details: UptimeCheckDetail): TimeSeries {
  const points = details.responseTimes.map((step) => ({ at: step.at, value: step.ms }));
  const latest = [...points].reverse().find((point) => point.value !== null)?.value ?? null;

  return { name: "Response", color: "var(--accent)", points, latest, filled: true };
}

/** The columns of the outages: the times are the server's, newest first. */
const outageColumns: TableColumn<CheckOutage>[] = [
  {
    key: "started",
    title: "Went down",
    sortable: false,
    main: true,
    cell: (outage) => formatClockTime(outage.startedAt),
  },
  {
    key: "ended",
    title: "Back up",
    sortable: false,
    cell: (outage) => (outage.endedAt ? formatClockTime(outage.endedAt) : "still down"),
  },
  { key: "for", title: "For", sortable: false, cell: (outage) => spanWords(outage.seconds * 1000) },
  { key: "why", title: "Why", sortable: false, priority: 2, cell: (outage) => outage.detail ?? "—" },
];

/** The columns of the runs, newest first; a run has no page of its own, so its row opens nothing. */
const runColumns: TableColumn<CheckResult>[] = [
  { key: "at", title: "When", sortable: false, main: true, cell: (result) => formatClockTime(result.at) },
  { key: "result", title: "Result", sortable: false, cell: (result) => (result.ok ? "Up" : "Failed") },
  { key: "took", title: "Took", sortable: false, cell: (result) => msWords(result.ms) },
  { key: "said", title: "Said", sortable: false, priority: 2, cell: (result) => result.detail ?? "—" },
];

/** The header's pill colour for a check's tone (VEY-192): down a warning, waiting the accent, paused grey. */
const heroTones: Record<CheckTone, HeroTone> = { bad: "bad", wait: "run", good: "ok", quiet: "off" };

/** Words such as `up for 3 days` as a sentence: `Up for 3 days.` */
function sentence(words: string): string {
  return `${words.charAt(0).toUpperCase()}${words.slice(1)}.`;
}

/** A check's areas (ADR 0058), in their own order; its history is Advanced. */
const checkAreas: AreaChoice[] = [
  { id: "now", label: "Now" },
  { id: "outages", label: "Outages", advanced: true },
  { id: "runs", label: "Runs", advanced: true },
];

/**
 * One uptime check (ADR 0049) as a thing's page (ADR 0058): its row, with its state, the line saying what needs the
 * person, and its pin; the strip of its areas; and the open area. Editors change, pause, resume, or delete it from here.
 *
 * - **Now**: its state and since when, its uptime and response time over the time range, and, when it is down, what it
 *   found and how to fix it. The Advanced view adds its settings.
 * - **Outages**, Advanced: the times it was down in the range.
 * - **Runs**, Advanced: its recent runs, or its Windows service's events.
 */
export function CheckScreen() {
  const { id = "", area: asked } = usePageParams();
  const area = openArea(checkAreas, asked);
  const { status } = useShell();
  const navigate = useNavigate();
  const [viewMode, setViewMode] = useViewMode();
  // The histories are Advanced (ADR 0058): Simple neither leads into them nor reads them.
  const advanced = viewMode === "advanced";
  const [params, setParams] = useSearchParams();
  const timeInBar = useTimeInBar();
  const { details, notFound, error, reload } = useUptimeCheck(id);
  // Each history is read only while its area is open, and only in the Advanced view.
  const outages = useCheckOutages(id, advanced && area.id === "outages");
  // A moment of the response chart or an outage opens the runs before a time of its own (ADR 0058).
  const beforeAsked = params.get("before");
  const before = beforeAsked !== null && !Number.isNaN(Date.parse(beforeAsked)) ? beforeAsked : null;
  const results = useCheckResults(id, advanced && area.id === "runs", before);
  const summary = useThingSummary("check", id, details?.check.environment ?? null, status.snapshot?.counts);
  const base = `/checks/${encodeURIComponent(id)}`;
  const pathOf = (each: string) => (each === "now" ? base : `${base}/${each}`);
  /** A check's runs before an instant, or the newest, keeping the range. */
  const runsBefore = (instant: string | null) =>
    keepView(instant ? `${base}/runs?${new URLSearchParams({ before: instant }).toString()}` : `${base}/runs`, params);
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

  const explained = useMemo(() => (details ? { details, now } : null), [details, now]);

  // The thing is named as its pin names it, once the check and its environment are read.
  useAssistantPage(checkAssistant, explained, details ? `check:${details.check.environment}:${id}` : null);

  if (notFound) {
    return (
      <PageRoot className="upt" data-view={viewMode}>
        <ScreenBar trail={[{ label: "Uptime checks", to: carryTime("/checks", params) }, { label: "Not found" }]} />
        <p className="up-empty">Veyra knows no such check, or your teams do not see it.</p>
      </PageRoot>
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
    <PageRoot className="upt" data-view={viewMode}>
      <ScreenBar
        trail={[
          { label: "Uptime checks", to: carryTime("/checks", params) },
          // The open area ends the trail, and the check's name leads back to its Now.
          ...(area.id === "now"
            ? [{ label: check?.name ?? "Check" }]
            : [{ label: check?.name ?? "Check", to: keepView(base, params) }, { label: area.label }]),
        ]}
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
          <OwnPageOnly>
            {/* The header every kind wears (VEY-192): the shield lit by the check's state. */}
            <div data-assistant-part="state" className="as-part-frame">
              <ThingHero
                kind="check"
                name={check.name}
                state={{ tone: heroTones[tone], words: stateLabels[check.state] }}
                pin={`check:${check.environment}:${id}`}
                line={
                  <>
                    <p>{sentence(sinceWords(check, now))}</p>
                    {summary && <ThingLine summary={summary} pathOf={pathOf} failing={check.state === "down"} />}
                  </>
                }
                facts={[
                  { icon: "globe", text: kindLabels[check.kind] },
                  { icon: "link", text: <span className="up-mono">{targetWords(check)}</span> },
                  {
                    icon: "eye",
                    text: check.watches && (
                      <>
                        Watches the {check.watches.kind}{" "}
                        <Link to={carryTime(watchesPath(check.watches, check.environment), params)}>
                          {check.watches.name}
                        </Link>
                      </>
                    ),
                  },
                  { icon: "clock", text: `Runs ${intervalWords(check)}` },
                  { icon: "lock", text: certificate && `Certificate expires ${certificate.text}`, advanced: true },
                ]}
                actions={
                  mayEdit
                    ? [
                        {
                          label: check.enabled ? "Pause" : "Resume",
                          icon: check.enabled ? "pause" : "play",
                          onClick: () => void setRunning(!check.enabled),
                        },
                        { label: "Change", icon: "edit", onClick: () => setEditing(true), primary: true },
                      ]
                    : []
                }
              />
            </div>
            <div data-assistant-part="areas" className="as-part-frame">
              <AreaStrip areas={checkAreas} open={area.id} summary={summary} pathOf={pathOf} />
            </div>
          </OwnPageOnly>

          {area.id === "now" && check.state === "down" && (
            <section className="up-needs" aria-label="What needs you" id="fix" data-assistant-part="needs">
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

          {area.id === "now" && (
            <section className="up-figures" aria-label="Figures" data-assistant-part="figures">
              <article className={`up-figure ${tone}`} data-figure>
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
              <article className="up-figure" data-figure>
                <header>
                  <h2>Uptime</h2>
                  <HelpTip label="Uptime">
                    The share of the time range the check was not down, counted from when it was added.
                  </HelpTip>
                </header>
                {advanced ? (
                  <Link
                    className="up-figure-value up-figure-link"
                    to={keepView(pathOf("outages"), params)}
                    aria-label={`Uptime ${uptimeWords(check.uptime)}: open the outages`}
                  >
                    {uptimeWords(check.uptime)}
                  </Link>
                ) : (
                  <p className="up-figure-value">{uptimeWords(check.uptime)}</p>
                )}
                <small>{details.outages === 1 ? "1 outage" : `${details.outages} outages`} in the range</small>
              </article>
              <article className="up-figure" data-figure>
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
                <article className={`up-figure ${certificate.tone}`} data-figure>
                  <header>
                    <h2>Certificate</h2>
                    <HelpTip label="Certificate">
                      When the server&apos;s certificate expires. The Certificate expiry rule gives advice 30 days
                      before, raises a warning 14 days before, and a critical alert 3 days before.
                    </HelpTip>
                  </header>
                  <p className="up-figure-value">{certificate.text}</p>
                  <small>
                    {check.certificateExpiresAt ? new Date(check.certificateExpiresAt).toLocaleDateString() : ""}
                  </small>
                </article>
              ) : (
                // When it last ran is plumbing, and the state already says how the last run ended (VEY-242).
                <article className="up-figure advanced-only" data-figure>
                  <header>
                    <h2>Last run</h2>
                    <HelpTip label="Last run">When the check last ran, or when the service last sent an event.</HelpTip>
                  </header>
                  {check.lastRunAt && advanced ? (
                    <Link
                      className="up-figure-value up-figure-link"
                      to={runsBefore(null)}
                      aria-label={`Last run ${formatClockTime(check.lastRunAt)}: open the runs`}
                    >
                      {formatClockTime(check.lastRunAt)}
                    </Link>
                  ) : (
                    <p className="up-figure-value">{check.lastRunAt ? formatClockTime(check.lastRunAt) : "—"}</p>
                  )}
                  <small>{check.lastDetail ?? "nothing to add"}</small>
                </article>
              )}
            </section>
          )}

          {area.id === "now" && check.kind !== "windows-service" && (
            <section className="up-card" aria-label="Response time" data-assistant-part="response">
              <header>
                <h2>Response time</h2>
                <HelpTip label="Response time">
                  The average time the target took to answer in each step of the range. A gap is a step whose runs all
                  failed, or one without runs. Point at the chart, or use the arrow keys, to read a step; a step lists
                  its runs.
                </HelpTip>
              </header>
              <TimeChart
                title={`Response time of ${check.name}`}
                series={[responseSeries(details)]}
                format={(value) => msWords(value)}
                tallest={320}
                moment={
                  advanced
                    ? (moment) => ({ href: runsBefore(moment.until), says: "Click to list the runs then" })
                    : undefined
                }
              />
            </section>
          )}

          {(area.id === "outages" || area.id === "runs") && !advanced && (
            <section className="up-card" aria-label={area.label}>
              <p className="up-empty">
                {area.label} are part of the Advanced view.{" "}
                <button type="button" className="button small" onClick={() => setViewMode("advanced")}>
                  Show the Advanced view
                </button>
              </p>
            </section>
          )}

          {area.id === "outages" && advanced && (
            <section className="up-card" aria-label="Outages" data-assistant-part="history">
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
                <DataTable
                  label="Outages"
                  columns={outageColumns}
                  rows={outages}
                  rowKey={(outage) => outage.startedAt}
                  row={(outage) => ({
                    href: runsBefore(
                      outage.endedAt ? new Date(Date.parse(outage.endedAt) + 60_000).toISOString() : null,
                    ),
                    says: "Click to list the runs around it",
                  })}
                  rowClass={(outage) => (outage.endedAt ? undefined : "bad")}
                  sort={null}
                />
              )}
            </section>
          )}

          {area.id === "runs" && advanced && (
            <section className="up-card" aria-label="Recent runs" data-assistant-part="history">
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
                <p className="up-empty">{before ? `No run before ${formatClockTime(before)}.` : "No run yet."}</p>
              ) : (
                <>
                  {before && (
                    <p className="up-before">
                      Runs before {formatClockTime(before)} · <Link to={runsBefore(null)}>Show the newest runs</Link>
                    </p>
                  )}
                  <DataTable
                    label="Recent runs"
                    columns={runColumns}
                    rows={results.results}
                    rowKey={(result) => result.at}
                    row={() => null}
                    rowClass={(result) => (result.ok ? undefined : "bad")}
                    sort={null}
                  />
                  {results.more && (
                    <button type="button" className="button small" onClick={results.loadMore}>
                      Older runs
                    </button>
                  )}
                </>
              )}
            </section>
          )}

          {/* What could be better on the check, such as a certificate that expires soon (ADR 0067). */}
          {area.id === "advice" && <ThingAdvice thing={`check:${check.environment}:${id}`} name={check.name} />}

          {area.id === "now" && (
            <section className="up-card advanced-only" aria-label="Settings" data-assistant-part="settings">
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
          )}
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
          onDeleted={() => navigate(carryTime("/checks", params))}
        />
      )}
    </PageRoot>
  );
}
