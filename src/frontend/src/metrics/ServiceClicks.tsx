import { useEffect, useId, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router";

import { api } from "../api/client";
import type { CatchRule, CatchRuleInput, ClickAction, ClickActions, MetricRange, SplitShare } from "../api/types";
import { useShell } from "../app/shellContext";
import { useMayEdit } from "../session/useMayEdit";
import { formatDuration } from "../traces/traceMath";
import { largestLayer, layerNames, layerOrder, layerTotals, percent } from "../traces/timeSplit";
import { BusyBox } from "../ui/BusyBox";
import { carryTime } from "../time/carryTime";
import { rangeWindow, rangeWords } from "./metricRange";
import { PanelName } from "./TileName";
import { useMetricData } from "./useMetricData";
import "./serviceClicks.css";

/** How many traces "Catch the next" asks for from an action's row, and the form's default (ADR 0086). */
const catchCount = 20;

/** How long a rule catches unless the person says otherwise, and how long Trace me lasts, in minutes. */
const catchMinutes = 30;

/** The sentence that goes with a link of one browser, shown once (ADR 0086). */
const linkWords = "Open this link in the browser you want traced; the code stays in that tab only.";

/** Props for {@link ServiceClicks}. */
export interface ServiceClicksProps {
  /** The browser app's service. */
  service: string;
  /** Its environment, or null for the one the shell has chosen. */
  environment: string | null;
  /** The range the page shows. */
  range: MetricRange;
}

/** The message of anything thrown, which for a refused request is the problem's title. */
function messageOf(failure: unknown): string {
  return failure instanceof Error ? failure.message : String(failure);
}

/**
 * A browser app's Clicks area (ADR 0086): where each action's time goes, from the click to the screen, at p50 and p95,
 * split by layer, the slowest click a click away; and the catch list, which traces the next clicks of an action, for
 * every visitor or only the person's own browser. Simple shows the split, the active rules, and the ways to catch;
 * Advanced adds the rules that ended in the last day.
 *
 * @param props - The service, its environment, and the range.
 */
export function ServiceClicks({ service, environment, range }: ServiceClicksProps) {
  const { status } = useShell();
  // Catch rules belong to one app, which is one service in one environment (ADR 0038).
  const appEnvironment = environment ?? status.environment;
  const mayEdit = useMayEdit("traces");
  // Asked again after a rule is made or stopped, keeping the list on screen meanwhile.
  const [version, setVersion] = useState(0);
  const [created, setCreated] = useState<{ link: string; words: string } | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [forming, setForming] = useState(false);
  // The time a rule has left is told from this, kept within half a minute.
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);

    return () => window.clearInterval(timer);
  }, []);

  const clicks = useMetricData(`clicks-${service}-${environment ?? ""}-${range}`, (signal) =>
    api.clickActions(service, environment, rangeWindow(range, Date.now()), signal),
  );
  const rules = useMetricData(
    `catch-rules-${service}-${appEnvironment ?? ""}`,
    (signal) => api.catchRules(service, appEnvironment ?? "", signal),
    { choices: String(version), waiting: appEnvironment === null },
  );

  async function create(input: Omit<CatchRuleInput, "service" | "environment">): Promise<boolean> {
    if (!appEnvironment) {
      return false;
    }

    setBusy(true);
    setFailure(null);

    try {
      const made = await api.createCatchRule({ service, environment: appEnvironment, ...input });

      setCreated(made.link ? { link: made.link, words: linkWords } : null);
      setVersion((count) => count + 1);

      return true;
    } catch (refused) {
      // A full list answers 409 with "Stop one first" in its title; it is said as the server says it.
      setFailure(messageOf(refused));

      return false;
    } finally {
      setBusy(false);
    }
  }

  async function stop(rule: CatchRule) {
    if (!appEnvironment) {
      return;
    }

    setFailure(null);

    try {
      await api.stopCatchRule(rule.id, service, appEnvironment);
      setVersion((count) => count + 1);
    } catch (refused) {
      setFailure(messageOf(refused));
    }
  }

  const traceMe = () =>
    create({
      action: null,
      route: null,
      onlyMine: true,
      slowerThanMs: null,
      failedOnly: false,
      maxTraces: null,
      minutes: catchMinutes,
    });

  const catchNext = (action: string) =>
    create({
      action,
      route: null,
      onlyMine: false,
      slowerThanMs: null,
      failedOnly: false,
      maxTraces: catchCount,
      minutes: catchMinutes,
    });

  if (clicks.notFound) {
    return (
      <p className="metrics-empty">
        {service} is not a browser app, so it has no clicks to trace. Settings → Browser apps adds a web app that runs
        in the browser.
      </p>
    );
  }

  const allRules = rules.data?.rules ?? [];
  const active = allRules.filter((rule) => rule.active);
  const ended = allRules.filter((rule) => !rule.active);

  return (
    <div className="sc">
      <section
        data-panel
        className="metric-panel wide sc-card"
        aria-labelledby="sc-actions"
        data-assistant-part="actions"
      >
        <div className="metric-panel-head">
          <PanelName id="sc-actions" name="Where the time went">
            Each action of the app, the most clicked first, with the time from the click to the screen split into the
            browser, the network and the path between, the backend, the database, and other calls. The thick bar is a
            typical click (p50), the thin one a slow click (p95), from the app&apos;s newest click traces in the range.
            A bar opens the action&apos;s slowest click.
          </PanelName>
          <span>{clicks.data ? `from ${clicks.data.traces} of the newest click traces` : "p50 and p95"}</span>
        </div>

        {clicks.error && (
          <p className="metrics-error" role="alert">
            {clicks.data ? `Could not refresh: ${clicks.error}.` : `The clicks could not be read: ${clicks.error}`}
          </p>
        )}

        {!clicks.data && !clicks.error && <BusyBox variant="inline" message="Reading the clicks…" />}

        {clicks.data && (
          <ActionSplits
            data={clicks.data}
            range={range}
            mayCatch={mayEdit && appEnvironment !== null}
            busy={busy}
            onCatch={(action) => void catchNext(action)}
          />
        )}
      </section>

      <section className="metric-panel wide sc-card sc-catch" aria-labelledby="sc-catch" data-assistant-part="catch">
        <div className="metric-panel-head">
          <PanelName id="sc-catch" name="Catch list">
            Rules that trace the next clicks beyond the app&apos;s share, until they caught enough or their time is up,
            whichever comes first. A rule for every visitor traces anyone&apos;s clicks; a rule for only your browser
            traces only the browser opened with its link. Trace me catches every action of your own browser for 30
            minutes. A rule keeps what it caught when it ends.
          </PanelName>
          <span>{rules.data ? `${rules.data.active} of ${rules.data.maxActive} active` : ""}</span>
        </div>

        {mayEdit && appEnvironment && (
          <div className="sc-tools">
            <button type="button" className="button small primary" disabled={busy} onClick={() => void traceMe()}>
              Trace me
            </button>
            <button
              type="button"
              className="button small"
              aria-expanded={forming}
              onClick={() => setForming((open) => !open)}
            >
              Catch the next…
            </button>
          </div>
        )}

        {!appEnvironment && (
          <p className="metrics-empty">Pick an environment to see and make the app&apos;s catch rules.</p>
        )}

        {failure && (
          <p className="metrics-error" role="alert">
            {failure}
          </p>
        )}

        {created && <LinkCard link={created.link} words={created.words} onDone={() => setCreated(null)} />}

        {forming && mayEdit && (
          <CatchForm
            actions={clicks.data?.actions ?? []}
            busy={busy}
            onCancel={() => setForming(false)}
            onSubmit={async (input) => {
              if (await create(input)) {
                setForming(false);
              }
            }}
          />
        )}

        {rules.error && !rules.data && (
          <p className="metrics-error" role="alert">
            The catch rules could not be read: {rules.error}
          </p>
        )}

        {rules.data &&
          (active.length === 0 ? (
            <p className="metrics-empty" data-panel-empty>
              No rule catches clicks now. The app traces its share of clicks, and every slow and failed one.
            </p>
          ) : (
            <RuleList
              rules={active}
              label="Active catch rules"
              now={now}
              mayStop={mayEdit}
              onStop={(rule) => void stop(rule)}
            />
          ))}
      </section>

      {ended.length > 0 && (
        <section
          className="metric-panel wide sc-card sc-ended advanced-only"
          aria-labelledby="sc-ended"
          data-assistant-part="ended"
        >
          <div className="metric-panel-head">
            <PanelName id="sc-ended" name="Ended in the last day">
              Catch rules that caught enough, ran out of time, or were stopped in the last day. What they caught stays
              with the app&apos;s traces.
            </PanelName>
          </div>
          <RuleList rules={ended} label="Ended catch rules" now={now} mayStop={false} onStop={() => undefined} />
        </section>
      )}
    </div>
  );
}

/** Props for {@link ActionSplits}. */
interface ActionSplitsProps {
  /** The app's actions. */
  data: ClickActions;
  /** The range, for the words when nothing was traced. */
  range: MetricRange;
  /** Whether the person may make a rule here. */
  mayCatch: boolean;
  /** Whether a rule is being made. */
  busy: boolean;
  /** Catches the next clicks of an action. */
  onCatch: (action: string) => void;
}

/** What the readout under the bars says: the segment under the pointer or the keyboard. */
interface Pointed {
  /** The action. */
  action: string;
  /** What the segment says. */
  words: string;
}

/**
 * The one sentence over the bars: the slowest typical click, and where most of its time went.
 *
 * @param actions - The actions.
 * @returns The sentence.
 */
function clicksSentence(actions: ClickAction[]): string {
  const split = actions.filter((action) => action.enough && action.p50);

  if (split.length === 0) {
    return "No action has enough clicks for a split yet; catch the next ones to see where their time goes.";
  }

  const slowest = split.reduce((most, action) =>
    (action.p50?.totalMs ?? 0) > (most.p50?.totalMs ?? 0) ? action : most,
  );
  const p50 = slowest.p50 as SplitShare;
  const most = largestLayer(p50);
  const where = most ? `, most of it ${layerNames[most.layer].toLowerCase()} (${percent(most.share)})` : "";

  return `${slowest.action} is the slowest typical click: ${formatDuration(p50.totalMs)} from the click to the screen${where}.`;
}

/** Each action's split at p50 and p95, with the layers' legend, the sentence, and the readout. */
function ActionSplits({ data, range, mayCatch, busy, onCatch }: ActionSplitsProps) {
  const [params] = useSearchParams();
  const [pointed, setPointed] = useState<Pointed | null>(null);

  if (data.actions.length === 0) {
    return (
      <p className="metrics-empty" data-panel-empty>
        No click was traced {rangeWords(range, "in")}. The app traces clicks once its pages wrap their actions with
        trackAction; Trace me traces your own.
      </p>
    );
  }

  // Every bar is drawn on one scale, the slowest p95, so actions compare at a glance.
  const scale = Math.max(1, ...data.actions.map((action) => action.p95?.totalMs ?? action.p50?.totalMs ?? 0));

  return (
    <>
      <p className="sc-sentence">{clicksSentence(data.actions)}</p>
      {!data.sampled && (
        <p className="sc-lean" role="note">
          Only slow, failed, and caught clicks arrived, so these figures lean slow. Settings → Browser apps sets the
          share of clicks traced.
        </p>
      )}
      <ul className="sc-legend" aria-label="Layers">
        {layerOrder.map((layer) => (
          <li key={layer} className={`sc-chip sc-${layer}`}>
            <span aria-hidden="true" />
            {layerNames[layer]}
          </li>
        ))}
      </ul>
      <ol className="sc-actions" aria-label="Actions">
        {data.actions.map((action) => {
          const href =
            action.slowestTraceId &&
            carryTime(
              `/traces/${encodeURIComponent(action.slowestTraceId)}${
                action.slowestStart ? `?at=${encodeURIComponent(action.slowestStart)}` : ""
              }`,
              params,
            );

          return (
            <li key={action.action} className="sc-action">
              <div className="sc-action-head">
                <b>{action.action}</b>
                {action.route && <code>{action.route}</code>}
                <span className="sc-count">
                  {action.clicks === 1 ? "1 click" : `${Math.round(action.clicks).toLocaleString("en-US")} clicks`}
                </span>
              </div>
              {action.enough && action.p50 && action.p95 ? (
                <>
                  <SplitBar
                    action={action.action}
                    which="p50"
                    split={action.p50}
                    scale={scale}
                    href={href}
                    onPoint={setPointed}
                  />
                  <SplitBar
                    action={action.action}
                    which="p95"
                    split={action.p95}
                    scale={scale}
                    href={href}
                    onPoint={setPointed}
                  />
                  <p className="sc-readout" aria-live="polite">
                    {pointed?.action === action.action
                      ? pointed.words
                      : `p50 ${formatDuration(action.p50.totalMs)} · p95 ${formatDuration(action.p95.totalMs)}`}
                  </p>
                </>
              ) : (
                <div className="sc-few">
                  <span>
                    {action.traces} of {data.enoughFor} clicks — not enough for a split yet
                  </span>
                  {mayCatch && (
                    <button
                      type="button"
                      className="button small"
                      disabled={busy}
                      aria-label={`Catch the next ${catchCount} clicks of ${action.action}`}
                      onClick={() => onCatch(action.action)}
                    >
                      Catch the next {catchCount}
                    </button>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </>
  );
}

/** Props for {@link SplitBar}. */
interface SplitBarProps {
  /** The action. */
  action: string;
  /** Which click it stands for: typical or slow. */
  which: "p50" | "p95";
  /** Its split. */
  split: SplitShare;
  /** The time the whole width stands for, in milliseconds. */
  scale: number;
  /** Where the slowest click opens, or null when none was kept. */
  href: string | null;
  /** Says what the segment under the pointer or the keyboard holds. */
  onPoint: (pointed: Pointed | null) => void;
}

/**
 * One bar of an action: its layers side by side in the order a click lives them, its width the click's time on the
 * shared scale. Each layer is a link to the slowest click that says its time and share under the pointer and on focus.
 */
function SplitBar({ action, which, split, scale, href, onPoint }: SplitBarProps) {
  const parts = layerTotals(split);
  const width = `${Math.max(2, (split.totalMs / scale) * 100)}%`;
  const label = which === "p50" ? "typical click (p50)" : "slow click (p95)";

  return (
    <div className={`sc-bar-row sc-${which}`}>
      <span className="sc-which">{which}</span>
      <div className="sc-track">
        <div className="sc-bar" style={{ width }} role="group" aria-label={`${action}, ${label}`}>
          {parts.map((part) => {
            const words = `${layerNames[part.layer]} ${formatDuration(part.ms)}, ${percent(part.share)} of a ${label}`;
            const segment = {
              className: `sc-seg sc-${part.layer}`,
              style: { flexGrow: part.ms },
              title: words,
              "aria-label": `${action}: ${words}`,
              onMouseEnter: () => onPoint({ action, words }),
              onMouseLeave: () => onPoint(null),
              onFocus: () => onPoint({ action, words }),
              onBlur: () => onPoint(null),
            };

            return href ? (
              <Link key={part.layer} to={href} {...segment} />
            ) : (
              <span key={part.layer} tabIndex={0} {...segment} />
            );
          })}
        </div>
      </div>
      <span className="sc-time">{formatDuration(split.totalMs)}</span>
    </div>
  );
}

/** Props for {@link RuleList}. */
interface RuleListProps {
  /** The rules, the newest first. */
  rules: CatchRule[];
  /** The list's name. */
  label: string;
  /** The time now, in milliseconds, for the time a rule has left. */
  now: number;
  /** Whether the person may stop a rule. */
  mayStop: boolean;
  /** Stops a rule. */
  onStop: (rule: CatchRule) => void;
}

/**
 * How long a rule has left, or when it ended.
 *
 * @param rule - The rule.
 * @param now - The time now, in milliseconds.
 * @returns The words.
 */
function timeLeft(rule: CatchRule, now: number): string {
  if (!rule.active) {
    return rule.stoppedAt ? "stopped" : "ended";
  }

  const minutes = Math.max(0, Math.round((Date.parse(rule.endsAt) - now) / 60_000));

  return minutes >= 120 ? `${Math.round(minutes / 60)} h left` : `${minutes} min left`;
}

/** What one rule catches, as chips. */
function ruleChips(rule: CatchRule): string[] {
  return [
    rule.route ? `on ${rule.route}` : null,
    rule.slowerThanMs !== null ? `slower than ${formatDuration(rule.slowerThanMs)}` : null,
    rule.failedOnly ? "failed only" : null,
    rule.onlyMine ? "only my browser" : "every visitor",
  ].filter((chip): chip is string => chip !== null);
}

/** The catch rules, each with what it catches, what it caught, its time, who made it, and Stop. */
function RuleList({ rules, label, now, mayStop, onStop }: RuleListProps) {
  return (
    <ul className="sc-rules" aria-label={label}>
      {rules.map((rule) => {
        const caught = rule.maxTraces !== null ? `${rule.caught} of ${rule.maxTraces}` : `${rule.caught} caught`;
        const share = rule.maxTraces ? Math.min(1, rule.caught / rule.maxTraces) : null;

        return (
          <li key={rule.id} className={rule.active ? "sc-rule on" : "sc-rule"} aria-label={rule.action ?? "Any action"}>
            <div className="sc-rule-main">
              <b>{rule.action ?? "Any action"}</b>
              <span className="sc-rule-chips">
                {ruleChips(rule).map((chip) => (
                  <span key={chip} className="sc-rule-chip">
                    {chip}
                  </span>
                ))}
              </span>
              <span className="sc-rule-meta">
                by {rule.mine ? `${rule.createdByName} (you)` : rule.createdByName} · {timeLeft(rule, now)}
              </span>
            </div>
            <div className="sc-rule-caught">
              <span>{caught}</span>
              {share !== null && (
                <span className="sc-rule-meter" aria-hidden="true">
                  <span style={{ width: `${share * 100}%` }} />
                </span>
              )}
            </div>
            {mayStop && rule.active && (
              <button
                type="button"
                className="button small quiet"
                aria-label={`Stop catching ${rule.action ?? "any action"}`}
                onClick={() => onStop(rule)}
              >
                Stop
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Props for {@link LinkCard}. */
interface LinkCardProps {
  /** The link of one browser, shown once. */
  link: string;
  /** What to do with it. */
  words: string;
  /** Hides it for good. */
  onDone: () => void;
}

/** The link of a rule for one browser, shown once, with Copy. */
function LinkCard({ link, words, onDone }: LinkCardProps) {
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2_000);
    } catch {
      setFailed(true);
    }
  }

  return (
    <div className="sc-link" role="region" aria-label="The link of your browser">
      <p>{words}</p>
      <div className="sc-link-row">
        <code>{link}</code>
        <button type="button" className="button small primary" onClick={() => void copy()}>
          {copied ? "Copied" : "Copy"}
        </button>
        <button type="button" className="button small quiet" onClick={onDone}>
          Done
        </button>
      </div>
      {failed && <p role="alert">The browser did not allow copying. Select the link and copy it by hand.</p>}
      <small>Veyra keeps only the code&apos;s hash, so the link is shown only now.</small>
    </div>
  );
}

/** Props for {@link CatchForm}. */
interface CatchFormProps {
  /** The app's actions, to pick from. */
  actions: ClickAction[];
  /** Whether a rule is being made. */
  busy: boolean;
  /** Closes the form. */
  onCancel: () => void;
  /** Makes the rule. */
  onSubmit: (input: Omit<CatchRuleInput, "service" | "environment">) => void | Promise<void>;
}

/** The form that makes a catch rule: what, whose, how many, how long, and only slow or failed clicks. */
function CatchForm({ actions, busy, onCancel, onSubmit }: CatchFormProps) {
  const id = useId();
  const [action, setAction] = useState("");
  const [onlyMine, setOnlyMine] = useState(false);
  const [maxTraces, setMaxTraces] = useState(String(catchCount));
  const [minutes, setMinutes] = useState(String(catchMinutes));
  const [slowerThan, setSlowerThan] = useState("");
  const [failedOnly, setFailedOnly] = useState(false);

  function submit(event: FormEvent) {
    event.preventDefault();

    void onSubmit({
      action: action === "" ? null : action,
      route: null,
      onlyMine,
      slowerThanMs: slowerThan.trim() === "" ? null : Number(slowerThan),
      failedOnly,
      maxTraces: maxTraces.trim() === "" ? null : Number(maxTraces),
      minutes: Number(minutes),
    });
  }

  return (
    <form className="sc-form" aria-label="Catch the next clicks" onSubmit={submit}>
      <label className="sc-field wide">
        <span>Action</span>
        <select value={action} onChange={(event) => setAction(event.target.value)}>
          <option value="">Any action</option>
          {actions.map((one) => (
            <option key={one.action} value={one.action}>
              {one.action}
            </option>
          ))}
        </select>
      </label>
      <fieldset className="sc-whose">
        <legend>Whose clicks</legend>
        <label className={onlyMine ? undefined : "on"}>
          <input type="radio" name={`${id}-whose`} checked={!onlyMine} onChange={() => setOnlyMine(false)} />
          Every visitor
        </label>
        <label className={onlyMine ? "on" : undefined}>
          <input type="radio" name={`${id}-whose`} checked={onlyMine} onChange={() => setOnlyMine(true)} />
          Only my browser
        </label>
      </fieldset>
      <label className="sc-field">
        <span>Traces at most</span>
        <input
          type="number"
          min={1}
          max={1_000}
          value={maxTraces}
          onChange={(event) => setMaxTraces(event.target.value)}
        />
        <small>Empty: until its time is up</small>
      </label>
      <label className="sc-field">
        <span>Minutes</span>
        <input
          type="number"
          min={1}
          max={1_440}
          required
          value={minutes}
          onChange={(event) => setMinutes(event.target.value)}
        />
        <small>At most 24 hours</small>
      </label>
      <label className="sc-field">
        <span>Slower than (ms)</span>
        <input
          type="number"
          min={1}
          max={600_000}
          placeholder="any"
          value={slowerThan}
          onChange={(event) => setSlowerThan(event.target.value)}
        />
        <small>Optional</small>
      </label>
      <label className="sc-check">
        <input type="checkbox" checked={failedOnly} onChange={(event) => setFailedOnly(event.target.checked)} />
        Failed clicks only
      </label>
      <div className="sc-form-foot">
        <button type="button" className="button small quiet" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="button small primary" disabled={busy}>
          Start catching
        </button>
      </div>
    </form>
  );
}
