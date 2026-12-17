import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router";

import { api } from "../api/client";
import type { BrowserAppKey, FrontEnd } from "../api/types";
import { allowFix, frontEndState, serviceFrom } from "./frontEndWords";
import { frameworks, snippetOf, type Framework } from "./snippets";

/** How often the open sheet asks whether the first page arrived. */
const pollMilliseconds = 3_000;

/** The usual limits; an Admin changes them on the front end's settings in Advanced. */
const visitorLimit = 600;
const appLimit = 20_000;

/** Props for {@link AddFrontEnd}. */
export interface AddFrontEndProps {
  /** Closes the sheet; the front end stays, waiting, if it was added. */
  onClose: () => void;
  /** Called once the front end is added, so the list behind shows it. */
  onAdded: () => void;
}

/**
 * Adds a front end in three steps, in one side sheet (ADR 0087): Add asks what it is and where it runs; Connect shows
 * the two values for the app, Veyra's one address and the new key, with a snippet per framework; then the sheet waits,
 * live, for the first page, and turns green when it arrives, or names the one problem with its fix.
 */
export function AddFrontEnd({ onClose, onAdded }: AddFrontEndProps) {
  const titleId = useId();
  const [added, setAdded] = useState<BrowserAppKey | null>(null);

  useEffect(() => {
    function close(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
      }
    }

    window.addEventListener("keydown", close);

    return () => window.removeEventListener("keydown", close);
  }, [onClose]);

  return (
    <>
      <div className="monitor-shade" aria-hidden="true" onClick={onClose} />
      <aside className="monitor-panel fe-sheet" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <header className="monitor-panel-head">
          <h2 id={titleId}>Add a front end</h2>
          <button type="button" className="button small quiet" onClick={onClose}>
            Close
          </button>
        </header>
        {added ? (
          <Connect added={added} onClose={onClose} />
        ) : (
          <Add
            onAdded={(key) => {
              setAdded(key);
              onAdded();
            }}
            onClose={onClose}
          />
        )}
      </aside>
    </>
  );
}

/** Props for {@link Steps}. */
interface StepsProps {
  /** The step shown: 1 Add, 2 Connect, 3 Open your app. */
  step: 1 | 2 | 3;
  /** Whether the last step is done too. */
  done?: boolean;
}

/** The three steps across the top, the done ones ticked. */
function Steps({ step, done = false }: StepsProps) {
  const names = ["Add", "Connect", "Open your app"];

  return (
    <ol className="fe-steps" aria-label="Steps">
      {names.map((name, index) => {
        const number = index + 1;
        const state = number < step || (done && number === step) ? "done" : number === step ? "on" : "next";

        return (
          <li key={name} className={state} aria-current={state === "on" ? "step" : undefined}>
            <span className="fe-step-dot" aria-hidden="true">
              {state === "done" ? "✓" : number}
            </span>
            {name}
            {state === "done" && <span className="visually-hidden"> (done)</span>}
          </li>
        );
      })}
    </ol>
  );
}

/** Props for {@link Add}. */
interface AddProps {
  /** Called with the new front end and its key. */
  onAdded: (key: BrowserAppKey) => void;
  /** Closes the sheet. */
  onClose: () => void;
}

/** Step 1: what it is and where it runs; the rest has defaults under More options. */
function Add({ onAdded, onClose }: AddProps) {
  const id = useId();
  const first = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("");
  const [where, setWhere] = useState<"site" | "local">("site");
  const [site, setSite] = useState("");
  const [service, setService] = useState<string | null>(null);
  const [environment, setEnvironment] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const local = where === "local";
  const serviceName = service ?? serviceFrom(name);
  const environmentName = environment ?? (local ? "Development" : "production");

  useEffect(() => first.current?.focus(), []);

  async function add(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);

    try {
      onAdded(
        await api.createBrowserApp({
          name: name.trim(),
          service: serviceName,
          environment: environmentName,
          origins: local ? [] : [site.trim()],
          visitorRecordsPerMinute: visitorLimit,
          appRecordsPerMinute: appLimit,
          traceRatePercent: null,
          allowLocalDevelopment: local,
        }),
      );
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
      setBusy(false);
    }
  }

  return (
    <form className="monitor-panel-body fe-body" onSubmit={(event) => void add(event)}>
      <Steps step={1} />
      <div className="fe-content">
        <h3>What is it?</h3>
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
          {serviceName && (
            <small>
              Shown everywhere as {name.trim()}; its service is {serviceName}
            </small>
          )}
        </label>

        <h3>Where does it run?</h3>
        <fieldset className="monitor-segments fe-where">
          <legend className="visually-hidden">Where does it run?</legend>
          <label className={local ? undefined : "on"}>
            <input type="radio" name={`${id}-where`} checked={!local} onChange={() => setWhere("site")} />A website
          </label>
          <label className={local ? "on" : undefined}>
            <input type="radio" name={`${id}-where`} checked={local} onChange={() => setWhere("local")} />
            On my machine
          </label>
        </fieldset>
        {local ? (
          <p className="fe-hint">
            Any port of localhost, 127.0.0.1, and [::1]. A port that changes needs nothing new. You can add the website
            later.
          </p>
        ) : (
          <label className="monitor-field wide">
            <span>Its address</span>
            <input
              type="url"
              value={site}
              required
              placeholder="https://app.example.com"
              onChange={(event) => setSite(event.target.value)}
            />
            <small>Only pages from this site may send with its key.</small>
          </label>
        )}

        <details className="fe-more">
          <summary>
            More options <span>· environment {environmentName}, usual limits, clicks traced as needed</span>
          </summary>
          <div className="monitor-fields">
            <label className="monitor-field">
              <span>Service</span>
              <input
                value={serviceName}
                required
                maxLength={200}
                onChange={(event) => setService(event.target.value)}
              />
            </label>
            <label className="monitor-field">
              <span>Environment</span>
              <input
                value={environmentName}
                required
                maxLength={100}
                onChange={(event) => setEnvironment(event.target.value)}
              />
            </label>
          </div>
          <p className="fe-hint">
            Limits and the share of clicks traced can be changed later, in Advanced on the Front ends page.
          </p>
        </details>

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
          Add and connect
        </button>
      </footer>
    </form>
  );
}

/** Props for {@link Connect}. */
interface ConnectProps {
  /** The new front end and its key, shown only here. */
  added: BrowserAppKey;
  /** Closes the sheet. */
  onClose: () => void;
}

/** Steps 2 and 3: the two values with a snippet, and the live wait for the first page under them. */
function Connect({ added, onClose }: ConnectProps) {
  const { app, secret } = added;
  const address = window.location.origin;
  const [framework, setFramework] = useState<Framework>("Blazor");
  const [seen, setSeen] = useState<FrontEnd | null>(null);
  const [allowing, setAllowing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const state = seen ? frontEndState(seen) : "waiting";
  const fix = state === "refused" ? allowFix(seen?.seen.refusedOrigin ?? null) : null;
  const snippet = snippetOf(framework, address, secret);

  useEffect(() => {
    const controller = new AbortController();

    async function look() {
      try {
        const found = (await api.frontEnds(controller.signal)).find((frontEnd) => frontEnd.id === app.id);
        setSeen(found ?? null);
      } catch {
        // The next look tries again; the sheet keeps waiting.
      }
    }

    void look();
    const timer = window.setInterval(() => void look(), pollMilliseconds);

    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, [app.id]);

  async function allow() {
    if (!fix || !seen) {
      return;
    }

    setAllowing(true);
    setError(null);

    try {
      const origins = fix.origin ? [...seen.origins, fix.origin] : seen.origins;
      await api.updateBrowserApp(app.id, {
        name: app.name,
        service: app.service,
        environment: app.environment,
        origins,
        visitorRecordsPerMinute: app.visitorRecordsPerMinute,
        appRecordsPerMinute: app.appRecordsPerMinute,
        traceRatePercent: app.traceRatePercent ?? null,
        allowLocalDevelopment: fix.local || seen.allowLocalDevelopment,
      });
      setSeen({
        ...seen,
        origins,
        allowLocalDevelopment: fix.local || seen.allowLocalDevelopment,
        seen: { ...seen.seen, refusedAt: null, refusedOrigin: null },
      });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setAllowing(false);
    }
  }

  return (
    <div className="monitor-panel-body fe-body">
      <Steps step={state === "waiting" ? 2 : 3} done={state === "receiving"} />
      <div className="fe-content">
        <h3>Put these two values in your app</h3>
        <p className="fe-hint">
          The address is the one your servers already send to. The key can only send, only from where the app runs, so
          it may stand in the page.
        </p>
        <Copyable label="Address and key" text={`Address  ${address}\nKey      ${secret}`} copy={secret} />

        <div className="fe-tabs" role="tablist" aria-label="Your app's framework">
          {frameworks.map((name) => (
            <button
              key={name}
              type="button"
              role="tab"
              aria-selected={framework === name}
              className={framework === name ? "on" : undefined}
              onClick={() => setFramework(name)}
            >
              {name}
            </button>
          ))}
        </div>
        <Copyable label={`Setup for ${framework}`} text={snippet.text} copy={snippet.text} />
        <p className="fe-hint">
          {snippet.then}{" "}
          <a href={snippet.guide} target="_blank" rel="noreferrer">
            The {framework === "Other" ? "browser apps" : framework} guide
          </a>{" "}
          has the rest.
        </p>

        <section className={`fe-status ${state}`} aria-live="polite" aria-label="Connection">
          <span className="fe-status-icon" aria-hidden="true" />
          <div>
            {state === "waiting" && (
              <>
                <b>Waiting for the first page…</b>
                <p>
                  Start your app and open it in a browser. This turns green by itself as soon as its first page reaches
                  Veyra.
                </p>
              </>
            )}
            {state === "receiving" && seen && (
              <>
                <b>Connected: its first page arrived</b>
                <p>
                  From {seen.seen.takenOrigin ?? "its site"}. Errors, slow clicks, and Web Vitals show on its page from
                  now on.
                </p>
              </>
            )}
            {state === "refused" && seen && (
              <>
                <b>A page from {seen.seen.refusedOrigin ?? "another site"} was refused</b>
                <p>
                  {app.name} does not run there yet. Allow it if the page is yours, or check the address in the app.
                </p>
                {fix && (
                  <button
                    type="button"
                    className="button small primary"
                    disabled={allowing}
                    onClick={() => void allow()}
                  >
                    {fix.label}
                  </button>
                )}
              </>
            )}
            {error && (
              <p className="settings-error" role="alert">
                {error}
              </p>
            )}
          </div>
        </section>
      </div>
      <footer className="monitor-panel-foot">
        {state === "receiving" ? (
          <Link className="button primary" to={`/services/${encodeURIComponent(app.service)}`} onClick={onClose}>
            Open {app.name}
          </Link>
        ) : (
          <>
            <span className="fe-foot-note">The key is shown only here; New key in Advanced gives another.</span>
            <button type="button" className="button quiet" onClick={onClose}>
              Finish later
            </button>
          </>
        )}
      </footer>
    </div>
  );
}

/** Props for {@link Copyable}. */
interface CopyableProps {
  /** What the block holds, for screen readers. */
  label: string;
  /** The text shown. */
  text: string;
  /** What Copy puts on the clipboard. */
  copy: string;
}

/** A block of text with a Copy button; says so when the browser does not allow copying. */
function Copyable({ label, text, copy }: CopyableProps) {
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);

  async function put() {
    try {
      await navigator.clipboard.writeText(copy);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2_000);
    } catch {
      setFailed(true);
    }
  }

  return (
    <div className="monitor-code">
      <button type="button" className="link-button" aria-label={`Copy: ${label}`} onClick={() => void put()}>
        {copied ? "Copied" : "Copy"}
      </button>
      <pre aria-label={label}>{text}</pre>
      {failed && <p role="alert">The browser did not allow copying. Select the text and copy it by hand.</p>}
    </div>
  );
}
