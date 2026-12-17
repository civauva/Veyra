import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router";

import { api } from "../api/client";
import type { BrowserApp, BrowserAppInput, BrowserAppKey } from "../api/types";
import { useAdminOnly } from "../session/useAdminOnly";
import { HelpTip } from "../ui/HelpTip";
import { ShowInAdvanced, useViewMode } from "../ui/ViewToggle";
import { ago } from "./monitoringFormat";

/** The limits a new app gets, as the server sets them when none are given (ADR 0038). */
const defaultVisitorLimit = 600;
const defaultAppLimit = 20_000;

/** What the server answers for a share of clicks outside 0 to 100, said the same before anything is sent (ADR 0086). */
const traceRateRefused = "The share of clicks traced must be between 0 and 100 percent.";

/**
 * How an app's share of traced clicks reads in its row (ADR 0086).
 *
 * @param rate - The fixed share in percent, or null when it adjusts itself.
 * @returns The words.
 */
function traceRateWords(rate: number | null | undefined): string {
  if (rate === null || rate === undefined) {
    return "clicks traced: adjusts itself, about 30 per action an hour";
  }

  return rate === 0 ? "clicks traced: only slow and failed ones" : `clicks traced: ${rate}%, fixed`;
}

/** What Veyra removes from every browser request before storing it, whatever the app sent (ADR 0038). */
const removed = [
  "Query strings and fragments of URLs; the page's route in url.template stays",
  "E-mail addresses, JSON Web Tokens, Bearer tokens, and the values of password, token, secret, and key",
  "End users (enduser.*, user.*) and client addresses; the address only counts toward the limit, in memory",
  "User agents, shortened to the browser and its major version, such as Chrome 131",
  "Everything in the resource but the app's own name, version, and browser; Veyra sets the service and environment",
];

/** The icon of a browser app: a browser window. */
function BrowserIcon() {
  return (
    <svg
      width={20}
      height={20}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      aria-hidden="true"
    >
      <rect x="3" y="4.5" width="18" height="15" rx="2.5" />
      <path d="M3 9h18 M6.5 6.8h.01 M9 6.8h.01" />
    </svg>
  );
}

/** The message of anything thrown. */
function messageOf(failure: unknown): string {
  return failure instanceof Error ? failure.message : String(failure);
}

/** A count with thousands separated, as the rest of Settings writes numbers. */
function count(value: number): string {
  return value.toLocaleString("en-US");
}

/**
 * Whether Veyra refused anything an app sent in the last hour, by site or by limit: the one thing about an app that
 * needs someone, so Simple shows only these (VEY-242).
 *
 * @param app - The app.
 * @returns True when anything was refused.
 */
function hadRefused(app: BrowserApp): boolean {
  return app.lastHour.refusedByOrigin + app.lastHour.refusedByLimit > 0;
}

/** Props for {@link BrowserApps}. */
export interface BrowserAppsProps {
  /** Whether it offers its own Add; false where the Add wizard adds them (ADR 0087). */
  adds?: boolean;
}

/**
 * Settings → Browser apps (ADR 0038): the web apps that send their errors, failed calls, and Web Vitals from the
 * browser. Each has a send key that can only send, its sites, and its limits; Admins add, change, re-key, and remove
 * them. A new key is shown once. Simple says in one line how many apps there are and how many had requests refused in
 * the last hour, and shows only those, with what it means and how to fix it, a new key, and Add; Advanced adds the
 * apps whose requests all arrive (VEY-242). On the Front ends page (ADR 0087) it is the Advanced part that changes each
 * front end, re-keys it, and removes it; the Add wizard there adds them.
 *
 * @param props - See {@link BrowserAppsProps}.
 * @returns The front ends' settings.
 */
export function BrowserApps({ adds = true }: BrowserAppsProps) {
  const [apps, setApps] = useState<BrowserApp[] | null>(null);
  const [editing, setEditing] = useState<{ app: BrowserApp | null } | null>(null);
  const [confirming, setConfirming] = useState<{ id: string; action: "key" | "remove" } | null>(null);
  const [shownKey, setShownKey] = useState<BrowserAppKey | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());
  const { mayChange } = useAdminOnly();
  const [mode] = useViewMode();

  const load = useCallback(
    () =>
      api
        .browserApps()
        .then((listed) => {
          setApps(listed);
          setNow(new Date());
          setError(null);
        })
        .catch((failure: unknown) => setError(messageOf(failure))),
    [],
  );

  useEffect(() => {
    void load();
  }, [load]);

  async function replaceKey(id: string) {
    try {
      setShownKey(await api.replaceBrowserAppKey(id));
      setConfirming(null);
      await load();
    } catch (failure) {
      setError(messageOf(failure));
    }
  }

  async function remove(id: string) {
    try {
      await api.deleteBrowserApp(id);
      setConfirming(null);
      await load();
    } catch (failure) {
      setError(messageOf(failure));
    }
  }

  // One address for every sender: Veyra tells a browser by its key (ADR 0087).
  const endpoint = window.location.origin;
  const refused = apps?.filter(hadRefused).length ?? 0;

  return (
    <div className="monitor" data-view={mode}>
      {apps && apps.length > 0 && (
        <p className={`monitor-summary ${refused > 0 ? "wait" : "ok"}`}>
          {apps.length} {apps.length === 1 ? "browser app" : "browser apps"} ·{" "}
          {refused > 0
            ? `${refused} had requests refused in the last hour`
            : "everything they sent in the last hour arrived"}
          {" · "}
          <ShowInAdvanced>Show them</ShowInAdvanced>
        </p>
      )}

      <div className="monitor-bar">
        <div className="monitor-kinds">
          <span className="monitor-kind on">
            Browser apps <small>{apps?.length ?? "…"}</small>
          </span>
          <HelpTip label="Browser apps">
            A web app that runs in the browser, such as a Blazor WebAssembly app, sends its errors, failed and slow API
            calls, and Web Vitals to {endpoint} with a key that can only send. Everyone can read that key in the page,
            so Veyra accepts it only from the app&apos;s own sites, within its limits, and writes what it sends as the
            app&apos;s own service and environment, without personal data.
          </HelpTip>
        </div>
        {mayChange && adds && (
          <div className="monitor-adds">
            <button type="button" className="button primary" onClick={() => setEditing({ app: null })}>
              + Add browser app
            </button>
          </div>
        )}
      </div>

      {error && (
        <p className="settings-error" role="alert">
          {error}
        </p>
      )}

      {shownKey && <KeyCard shown={shownKey} endpoint={endpoint} onDone={() => setShownKey(null)} />}

      {adds && apps?.length === 0 && !shownKey && (
        <div className="monitor-card monitor-empty">
          <b>No browser app yet</b>
          <p>
            Add a web app that runs in the browser. Veyra gives it a key that can only send, accepts it only from the
            sites you list, and shows its errors and failed API calls as a service of its own, linked to its API&apos;s
            traces.
          </p>
        </div>
      )}

      {apps?.map((app) => (
        <article key={app.id} className="monitor-card monitor-server advanced-only" aria-label={app.name}>
          <span className="monitor-icon">
            <BrowserIcon />
          </span>
          <div className="monitor-main">
            <b>{app.name}</b>
            <span className="monitor-meta">
              <Link to={`/services/${encodeURIComponent(app.service)}`}>{app.service}</Link> · {app.environment} · key{" "}
              {app.displayPrefix}… · {app.origins.join(", ")}
            </span>
            <span className="monitor-meta">
              {count(app.visitorRecordsPerMinute)} records a minute per visitor · {count(app.appRecordsPerMinute)} for
              the app · {app.lastUsedAt ? `last sent ${ago(app.lastUsedAt, now)}` : "nothing sent with this key yet"}
            </span>
            <span className="monitor-meta">{traceRateWords(app.traceRatePercent)}</span>
            <Traffic app={app} />
          </div>
          <div className="monitor-actions">
            {!mayChange ? null : confirming?.id === app.id ? (
              <>
                <button
                  type="button"
                  className="button small danger"
                  onClick={() => void (confirming.action === "key" ? replaceKey(app.id) : remove(app.id))}
                >
                  {confirming.action === "key" ? `Replace the key of ${app.name}` : `Remove ${app.name}`}
                </button>
                <button type="button" className="button small quiet" onClick={() => setConfirming(null)}>
                  Keep
                </button>
              </>
            ) : (
              <>
                <button type="button" className="button small quiet" onClick={() => setEditing({ app })}>
                  Edit
                </button>
                <button
                  type="button"
                  className="button small quiet"
                  onClick={() => setConfirming({ id: app.id, action: "key" })}
                >
                  New key
                </button>
                <button
                  type="button"
                  className="button small quiet"
                  onClick={() => setConfirming({ id: app.id, action: "remove" })}
                >
                  Remove
                </button>
              </>
            )}
          </div>
        </article>
      ))}

      {editing && (
        <BrowserAppPanel
          app={editing.app}
          onClose={() => setEditing(null)}
          onSaved={(key) => {
            setEditing(null);

            if (key) {
              setShownKey(key);
            }

            void load();
          }}
        />
      )}
    </div>
  );
}

/** Props for {@link Traffic}. */
interface TrafficProps {
  /** The app whose last hour is shown. */
  app: BrowserApp;
}

/** The app's last hour: what Veyra took, and what it refused by site or by limit, with what that means. */
function Traffic({ app }: TrafficProps) {
  const { taken, refusedByOrigin, refusedByLimit } = app.lastHour;
  const refused = refusedByOrigin + refusedByLimit;

  return (
    <span className={`monitor-why ${refused > 0 ? "wait" : "ok"}`}>
      Last hour: {count(taken)} taken
      {refused > 0 && ` · ${count(refusedByOrigin)} refused by site · ${count(refusedByLimit)} over the limit`}{" "}
      <HelpTip label={`Last hour of ${app.name}`}>
        Records, spans, and points Veyra took from this app in the last hour, counted since Veyra last started. Refused
        by site means a page on a site this app does not list sent with its key: add the site if it is the app&apos;s
        own, or replace the key if it is not. Over the limit means one visitor or the whole app sent more in a minute
        than its limits allow; raise them if the app is busy, or look for a page that sends in a loop.
      </HelpTip>
    </span>
  );
}

/** Props for {@link KeyCard}. */
interface KeyCardProps {
  /** The app and its new key. */
  shown: BrowserAppKey;
  /** Where browsers send: Veyra's one address, `https://<veyra>`, the same the servers use (ADR 0087). */
  endpoint: string;
  /** Hides the key for good. */
  onDone: () => void;
}

/** The new key, shown once, with what the app's configuration needs. */
function KeyCard({ shown, endpoint, onDone }: KeyCardProps) {
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  const setup = [
    `Key:       ${shown.secret}`,
    `Address:   ${endpoint}  (the same as your servers'; /v1/logs, /v1/traces, /v1/metrics)`,
    `Header:    Authorization: Bearer <key>`,
    `Service:   ${shown.app.service} in ${shown.app.environment}, set by Veyra`,
  ].join("\n");

  async function copy() {
    try {
      await navigator.clipboard.writeText(shown.secret);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2_000);
    } catch {
      setFailed(true);
    }
  }

  return (
    <section className="monitor-card monitor-install" aria-label={`The key of ${shown.app.name}`}>
      <h3>The send key of {shown.app.name}</h3>
      <p>
        Copy it now: Veyra keeps only its hash and never shows it again. It can only send, only from the app&apos;s
        sites, so it may stand in the page&apos;s configuration.
      </p>
      <div className="monitor-code">
        <button type="button" className="link-button" aria-label="Copy the key" onClick={() => void copy()}>
          {copied ? "Copied" : "Copy"}
        </button>
        <pre aria-label="Send key and setup">{setup}</pre>
      </div>
      {failed && <p role="alert">The browser did not allow copying. Select the key and copy it by hand.</p>}
      <p>
        Set the app up as <code>docs/integrations/blazor-webassembly.md</code> says: the OpenTelemetry web SDK next to
        Blazor, sending to this endpoint with this key.
      </p>
      <div>
        <button type="button" className="button small" onClick={onDone}>
          I copied it
        </button>
      </div>
    </section>
  );
}

/** Props for {@link BrowserAppPanel}. */
interface BrowserAppPanelProps {
  /** The app to change, or null to add one. */
  app: BrowserApp | null;
  /** Closes the panel. */
  onClose: () => void;
  /** Called after the save, with the new key when an app was added. */
  onSaved: (key: BrowserAppKey | null) => void;
}

/**
 * The side panel that adds or changes a browser app: what it is, the sites it sends from, its limits, and the share of
 * clicks it traces (ADR 0086), with what Veyra removes before storing anything.
 */
function BrowserAppPanel({ app, onClose, onSaved }: BrowserAppPanelProps) {
  const titleId = useId();
  const first = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(app?.name ?? "");
  const [service, setService] = useState(app?.service ?? "");
  const [environment, setEnvironment] = useState(app?.environment ?? "production");
  const [origins, setOrigins] = useState(app?.origins.join("\n") ?? "");
  // Any port of this machine, for a developer's own runs (ADR 0087).
  const [localDevelopment, setLocalDevelopment] = useState(app?.allowLocalDevelopment ?? false);
  const [visitorLimit, setVisitorLimit] = useState(String(app?.visitorRecordsPerMinute ?? defaultVisitorLimit));
  const [appLimit, setAppLimit] = useState(String(app?.appRecordsPerMinute ?? defaultAppLimit));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // A share left empty adjusts itself; a fixed one, 0 included, is the Admin's (ADR 0086).
  const [adjusting, setAdjusting] = useState(app?.traceRatePercent === null || app?.traceRatePercent === undefined);
  const [traceRate, setTraceRate] = useState(
    app?.traceRatePercent === null || app?.traceRatePercent === undefined ? "10" : String(app.traceRatePercent),
  );

  useEffect(() => {
    first.current?.focus();
  }, []);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
      }
    }

    window.addEventListener("keydown", onKey);

    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  function input(): BrowserAppInput {
    return {
      name: name.trim(),
      service: service.trim(),
      environment: environment.trim(),
      origins: origins
        .split(/[\s,]+/)
        .map((origin) => origin.trim())
        .filter((origin) => origin.length > 0),
      visitorRecordsPerMinute: Number(visitorLimit),
      appRecordsPerMinute: Number(appLimit),
      traceRatePercent: adjusting ? null : Number(traceRate),
      allowLocalDevelopment: localDevelopment,
    };
  }

  async function save(event: FormEvent) {
    event.preventDefault();

    // Said as the server says it, without a round trip: an empty box or a share outside 0 to 100 (ADR 0086).
    const fixed = Number(traceRate);

    if (!adjusting && (traceRate.trim() === "" || !Number.isFinite(fixed) || fixed < 0 || fixed > 100)) {
      setError(traceRateRefused);

      return;
    }

    setBusy(true);
    setError(null);

    try {
      if (app) {
        await api.updateBrowserApp(app.id, input());
        onSaved(null);
      } else {
        onSaved(await api.createBrowserApp(input()));
      }
    } catch (failure) {
      setError(messageOf(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="monitor-shade" aria-hidden="true" onClick={onClose} />
      <aside className="monitor-panel" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <header className="monitor-panel-head">
          <h2 id={titleId}>{app ? `Change ${app.name}` : "Add a browser app"}</h2>
          <button type="button" className="button small quiet" onClick={onClose}>
            Close
          </button>
        </header>

        <form className="monitor-panel-body" onSubmit={(event) => void save(event)}>
          <div className="monitor-panel-steps">
            <section className="monitor-step" aria-labelledby={`${titleId}-app`}>
              <span className="monitor-step-number" aria-hidden="true">
                1
              </span>
              <div>
                <h3 id={`${titleId}-app`}>The app</h3>
                <p>Veyra writes everything the app sends as this service and environment, whatever the page says.</p>
                <label className="monitor-field wide">
                  <span>Name</span>
                  <input
                    ref={first}
                    value={name}
                    required
                    maxLength={200}
                    placeholder="Shop web app"
                    onChange={(event) => setName(event.target.value)}
                  />
                </label>
                <div className="monitor-fields">
                  <label className="monitor-field">
                    <span>Service</span>
                    <input
                      value={service}
                      required
                      maxLength={200}
                      placeholder="shop-web"
                      onChange={(event) => setService(event.target.value)}
                    />
                    <small>Shown next to its API, such as shop-api</small>
                  </label>
                  <label className="monitor-field">
                    <span>Environment</span>
                    <input
                      value={environment}
                      required
                      maxLength={100}
                      onChange={(event) => setEnvironment(event.target.value)}
                    />
                    <small>One app per service and environment</small>
                  </label>
                </div>
              </div>
            </section>

            <section className="monitor-step" aria-labelledby={`${titleId}-sites`}>
              <span className="monitor-step-number" aria-hidden="true">
                2
              </span>
              <div>
                <h3 id={`${titleId}-sites`}>Its sites</h3>
                <p>
                  The addresses the app runs on, each as scheme and host, such as https://app.example.com. Pages on
                  other sites cannot send with its key from a browser.
                </p>
                <label className="monitor-field wide">
                  <span>Sites</span>
                  <textarea
                    value={origins}
                    required={!localDevelopment}
                    rows={3}
                    placeholder={"https://app.example.com\nhttps://staging.example.com"}
                    onChange={(event) => setOrigins(event.target.value)}
                  />
                  <small>One per line; up to twenty</small>
                </label>
                <label className="monitor-check">
                  <input
                    type="checkbox"
                    checked={localDevelopment}
                    onChange={(event) => setLocalDevelopment(event.target.checked)}
                  />
                  <span>
                    <b>Local development</b> also takes it from this machine on any port: localhost, 127.0.0.1, and
                    [::1]. A port that changes needs no new site.
                  </span>
                </label>
              </div>
            </section>

            <section className="monitor-step" aria-labelledby={`${titleId}-limits`}>
              <span className="monitor-step-number" aria-hidden="true">
                3
              </span>
              <div>
                <h3 id={`${titleId}-limits`}>Limits</h3>
                <p>
                  Over a limit, Veyra refuses the request for the rest of the minute and counts it; nothing is queued. A
                  page sends a few records a minute, so the defaults leave room.
                </p>
                <div className="monitor-fields">
                  <label className="monitor-field">
                    <span>Per visitor</span>
                    <input
                      type="number"
                      min={1}
                      max={100_000}
                      required
                      value={visitorLimit}
                      onChange={(event) => setVisitorLimit(event.target.value)}
                    />
                    <small>Records a minute from one address</small>
                  </label>
                  <label className="monitor-field">
                    <span>For the app</span>
                    <input
                      type="number"
                      min={1}
                      max={1_000_000}
                      required
                      value={appLimit}
                      onChange={(event) => setAppLimit(event.target.value)}
                    />
                    <small>Records a minute from all visitors</small>
                  </label>
                </div>
              </div>
            </section>

            <section className="monitor-step" aria-labelledby={`${titleId}-clicks`}>
              <span className="monitor-step-number" aria-hidden="true">
                4
              </span>
              <div>
                <h3 id={`${titleId}-clicks`}>
                  Share of clicks traced{" "}
                  <HelpTip label="Share of clicks traced">
                    Slow and failed clicks are always traced. Beyond them, Veyra traces a share of clicks so each
                    action&apos;s Clicks area can say where its time goes. Adjusting itself keeps about 30 traces per
                    action per hour, within 60 a minute for the app, so a busy action is traced rarely and a rare one
                    often. A fixed share traces that percent of every action&apos;s clicks; 0% traces only slow and
                    failed ones.
                  </HelpTip>
                </h3>
                <p>
                  Slow and failed clicks are always traced. A share beyond them shows where a typical click&apos;s time
                  goes.
                </p>
                <fieldset className="monitor-segments">
                  <legend className="visually-hidden">Share of clicks traced</legend>
                  <label className={adjusting ? "on" : undefined}>
                    <input
                      type="radio"
                      name={`${titleId}-rate`}
                      checked={adjusting}
                      onChange={() => setAdjusting(true)}
                    />
                    Adjusts itself (recommended)
                  </label>
                  <label className={adjusting ? undefined : "on"}>
                    <input
                      type="radio"
                      name={`${titleId}-rate`}
                      checked={!adjusting}
                      onChange={() => setAdjusting(false)}
                    />
                    A fixed share
                  </label>
                </fieldset>
                {adjusting ? (
                  <p className="monitor-why ok">
                    About 30 traces per action per hour, within 60 a minute for the app; an action not seen yet is
                    traced at 10%.
                  </p>
                ) : (
                  <div className="monitor-fields">
                    <label className="monitor-field narrow">
                      <span>Percent of clicks</span>
                      <input
                        type="number"
                        step="any"
                        inputMode="decimal"
                        value={traceRate}
                        onChange={(event) => setTraceRate(event.target.value)}
                      />
                      <small>0 to 100; 0 traces only slow and failed clicks</small>
                    </label>
                  </div>
                )}
              </div>
            </section>

            <section className="monitor-step" aria-labelledby={`${titleId}-data`}>
              <span className="monitor-step-number" aria-hidden="true">
                5
              </span>
              <div>
                <h3 id={`${titleId}-data`}>Personal data, removed before storing</h3>
                <ul>
                  {removed.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              </div>
            </section>

            {error && (
              <p className="settings-error" role="alert">
                {error}
              </p>
            )}
          </div>

          <footer className="monitor-panel-foot">
            <button type="button" className="button quiet" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="button primary" disabled={busy}>
              {app ? "Save" : "Add and show the key"}
            </button>
          </footer>
        </form>
      </aside>
    </>
  );
}
