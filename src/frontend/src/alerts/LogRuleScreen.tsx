import { type FormEvent, useEffect, useId, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";

import { api, ApiError } from "../api/client";
import type { LogQueryRefusal, LogRule, LogRuleSeverity, LogWindows, NotificationChannel } from "../api/types";
import { useShell } from "../app/shellContext";
import { useAssistantPage } from "../assistant";
import { exploreWith } from "../explore/exploreAddress";
import { formatClock, formatCount } from "../logs/format";
import { QueryRefused } from "../logs/QueryRefused";
import { refusalOf } from "../logs/queryRefusal";
import { isAdmin } from "../session/access";
import { useMayEdit } from "../session/useMayEdit";
import { useSession } from "../session/useSession";
import { HelpTip } from "../ui/HelpTip";
import { TimeChart, type TimeMoment } from "../ui/instruments";
import { ScreenBar } from "../ui/ScreenBar";
import { useViewMode } from "../ui/ViewToggle";
import { alertSeverityOf, comparisonWords, formatLines, formatMinutes, rememberLogRule } from "./logRules";
import {
  firingSentence,
  firingsOf,
  firingTimes,
  formOf,
  inputOf,
  type LogRuleForm,
  thresholdOf,
  windowChoices,
} from "./logRuleForm";
import { logRuleAssistant } from "./LogRuleScreen.assistant";
import "./logRule.css";

/** The levels in the order the editor offers them, with what each means (ADR 0061). */
const levels: { value: LogRuleSeverity; label: string; means: string }[] = [
  { value: "critical", label: "Critical", means: "Act now: channels are told at once." },
  { value: "warning", label: "Warning", means: "Needs care within a day: channels that want warnings are told." },
  { value: "advice", label: "Advice", means: "A recommendation on the Alerts screen; never sent." },
];

/** The colour of a level, for the preview's bars that would have alerted and its threshold line. */
const toneOf: Record<LogRuleSeverity, { color: string; tone: "bad" | "warn" | "advice" }> = {
  critical: { color: "var(--error-fg)", tone: "bad" },
  warning: { color: "var(--warning-fg)", tone: "warn" },
  advice: { color: "var(--advice-fg)", tone: "advice" },
};

/** The message of anything thrown. */
function messageOf(failure: unknown): string {
  return failure instanceof Error ? failure.message : String(failure);
}

/** The per-field reasons of a refused save, as the server words them. */
function fieldErrorsOf(failure: unknown): Record<string, string> {
  if (!(failure instanceof ApiError) || typeof failure.body !== "object" || failure.body === null) {
    return {};
  }

  const errors = (failure.body as { errors?: Record<string, string[] | string> }).errors ?? {};

  return Object.fromEntries(
    Object.entries(errors).map(([field, messages]) => [
      field.charAt(0).toLowerCase() + field.slice(1),
      Array.isArray(messages) ? messages.join(" ") : messages,
    ]),
  );
}

/** What the preview shows: nothing yet, the windows, a refusal, or why the query cannot be counted. */
type PreviewState =
  | { kind: "idle" }
  | { kind: "loading"; last: LogWindows | null }
  | { kind: "ready"; windows: LogWindows }
  | { kind: "refused"; refusal: LogQueryRefusal }
  | { kind: "failed"; message: string };

/**
 * An alert rule on a person's own log query (ADR 0060 section 5), new or saved: its name, query, condition, window,
 * level, what it is on, its channels, and what its alert means and how to fix it, beside a preview of the last 24
 * hours in windows of the rule's length, where each bar opens its lines in Explore and the threshold is drawn across.
 * Below the preview, what the rule costs and how it reads in Simple. Viewers read the rule; Editors save, change, and
 * delete it. The server checks every field and names a wrong one under it.
 *
 * Opened from Explore's "Alert on this query", a new rule starts with the query, its environment, and the one service
 * the query names. A saved rule's address is its own, so a link to it from an alert or a list opens it.
 */
export function LogRuleScreen() {
  const { id = "new" } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { status } = useShell();
  const { state } = useSession();
  const [viewMode] = useViewMode();
  const mayEdit = useMayEdit("alerts");
  const admin = state.status === "signedIn" && isAdmin(state.session);
  const isNew = id === "new";
  const [found, setRule] = useState<LogRule | null>(null);
  const [notFound, setMissing] = useState(false);
  // A new rule has nothing saved, whatever the address showed before.
  const rule = isNew ? null : found;
  const missing = !isNew && notFound;
  const [form, setForm] = useState<LogRuleForm>(() =>
    formOf(null, withEnvironment(params, status.environment ?? null)),
  );
  const [fields, setFields] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [previewed, setPreview] = useState<PreviewState>({ kind: "idle" });
  const [environments, setEnvironments] = useState<string[]>([]);
  const [channels, setChannels] = useState<NotificationChannel[] | null>(null);
  const [used, setUsed] = useState<{ count: number; limit: number } | null>(null);
  const formId = useId();
  useAssistantPage(logRuleAssistant, rule, null);

  // A saved rule is read once per address; a new one starts from the address.
  useEffect(() => {
    if (isNew) {
      return undefined;
    }

    const controller = new AbortController();

    api
      .logRule(id, controller.signal)
      .then((found) => {
        setRule(found);
        setForm(formOf(found, new URLSearchParams()));
      })
      .catch((failure: unknown) => {
        if (failure instanceof ApiError && failure.status === 404) {
          setMissing(true);
        } else if (!controller.signal.aborted) {
          setError(messageOf(failure));
        }
      });

    return () => controller.abort();
  }, [id, isNew]);

  // What the form offers: the environments, the channels Admins may pick from, and how many rules there are.
  useEffect(() => {
    const controller = new AbortController();

    api
      .homeEnvironments("", controller.signal)
      .then((choices) => setEnvironments(choices.environments.map((one) => one.name)))
      .catch(() => setEnvironments([]));
    api
      .logRules(controller.signal)
      .then((list) => setUsed({ count: list.rules.length, limit: list.limit }))
      .catch(() => setUsed(null));

    if (admin) {
      api
        .listChannels()
        .then((list) => setChannels(list.channels))
        .catch(() => setChannels(null));
    }

    return () => controller.abort();
  }, [admin]);

  // The preview follows the query and the condition, a moment after the typing stops.
  const threshold = thresholdOf(form);
  const query = form.query.trim();
  const previewable = query !== "" && !Number.isNaN(threshold);
  const preview: PreviewState = previewable ? previewed : { kind: "idle" };

  useEffect(() => {
    if (!previewable) {
      return undefined;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setPreview((before) => ({ kind: "loading", last: before.kind === "ready" ? before.windows : null }));
      api
        .logWindows(
          {
            q: query,
            environment: form.environment.trim() || null,
            windowMinutes: form.windowMinutes,
            comparison: form.comparison,
            threshold,
          },
          controller.signal,
        )
        .then((windows) => setPreview({ kind: "ready", windows }))
        .catch((failure: unknown) => {
          if (controller.signal.aborted) {
            return;
          }

          const refusal = refusalOf(failure);

          setPreview(refusal ? { kind: "refused", refusal } : { kind: "failed", message: messageOf(failure) });
        });
    }, 500);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [previewable, query, form.environment, form.windowMinutes, form.comparison, threshold]);

  function change(next: Partial<LogRuleForm>) {
    setForm((before) => ({ ...before, ...next }));
    setSaved(null);
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setFields({});

    try {
      const stored = rule ? await api.updateLogRule(rule.id, inputOf(form)) : await api.createLogRule(inputOf(form));

      rememberLogRule(stored);
      setRule(stored);
      setForm(formOf(stored, new URLSearchParams()));
      setSaved(rule && stored.version > rule.version ? "Saved. The changed query counts from now." : "Saved.");

      if (!rule) {
        navigate(`/alerts/log-rules/${encodeURIComponent(stored.id)}`, { replace: true });
      }
    } catch (failure) {
      setFields(fieldErrorsOf(failure));
      setError(messageOf(failure));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!rule) {
      return;
    }

    setBusy(true);
    setError(null);

    try {
      await api.deleteLogRule(rule.id);
      navigate("/alerts");
    } catch (failure) {
      setError(messageOf(failure));
      setBusy(false);
    }
  }

  /** A field's reason from the server, tied to its input for screen readers. */
  function reason(field: string) {
    return fields[field] ? (
      <small className="lr-field-error" id={`${formId}-${field}-error`}>
        {fields[field]}
      </small>
    ) : null;
  }

  /** The attributes that tie a field to its reason. */
  function described(field: string) {
    return fields[field]
      ? { "aria-invalid": true as const, "aria-describedby": `${formId}-${field}-error` }
      : { "aria-invalid": false as const };
  }

  const title = isNew ? "New alert rule from a log query" : (rule?.name ?? "Alert rule on a log query");
  const trail = [
    { label: "Alerts", to: "/alerts" },
    { label: "Your rules", to: "/alerts#your-rules" },
    { label: isNew ? "New" : (rule?.name ?? "Rule") },
  ];

  if (missing) {
    return (
      <main className="lr" data-view={viewMode}>
        <ScreenBar trail={trail} view />
        <p className="lr-empty">
          Veyra has no rule with this ID; it may have been deleted. <Link to="/alerts">Back to the alerts</Link>
        </p>
      </main>
    );
  }

  const ready = preview.kind === "ready" ? preview.windows : preview.kind === "loading" ? preview.last : null;

  return (
    <main className="lr" data-view={viewMode}>
      <ScreenBar trail={trail} view />
      <header className="lr-head" data-assistant-part="head">
        <h1>{title}</h1>
        <p>
          {mayEdit
            ? "Veyra counts the lines your query matches as they are written, and alerts when a window holds more or fewer than you say."
            : "You can read this rule; Editors change it."}
        </p>
        {rule?.broken && (
          <p className="lr-broken" role="alert">
            Its query no longer parses, so nothing is counted: {rule.broken}
          </p>
        )}
      </header>

      <div className="lr-columns">
        <form className="lr-card lr-form" onSubmit={save} aria-label="Rule" noValidate data-assistant-part="form">
          <fieldset disabled={!mayEdit || busy}>
            <div className="lr-field">
              <label htmlFor={`${formId}-name`}>Name</label>
              <input
                id={`${formId}-name`}
                value={form.name}
                maxLength={120}
                placeholder="Billing charges failing"
                onChange={(event) => change({ name: event.target.value })}
                {...described("name")}
              />
              {reason("name")}
            </div>

            <div className="lr-field">
              <label htmlFor={`${formId}-query`}>
                Query
                <HelpTip label="Query">
                  A log query as Explore takes it, such as service:billing AND level&gt;=error AND &quot;Charge
                  for&quot;. Each line it matches counts once, as it is written. Lines a drop rule removes are never
                  counted.
                </HelpTip>
              </label>
              <textarea
                id={`${formId}-query`}
                className="lr-mono"
                rows={2}
                value={form.query}
                spellCheck={false}
                placeholder='service:billing AND level>=error AND "Charge for"'
                onChange={(event) => change({ query: event.target.value })}
                {...described("query")}
              />
              {reason("query")}
              {query && (
                <small>
                  <Link to={exploreWith("logs", { q: query, range: "24h" })}>Open its lines in Explore</Link>
                </small>
              )}
            </div>

            <div className="lr-trio">
              <div className="lr-field">
                <label htmlFor={`${formId}-comparison`}>When</label>
                <div className="lr-when">
                  <select
                    id={`${formId}-comparison`}
                    aria-label="When the count is"
                    value={form.comparison}
                    onChange={(event) => change({ comparison: event.target.value === "below" ? "below" : "above" })}
                  >
                    <option value="above">more than</option>
                    <option value="below">fewer than</option>
                  </select>
                  <input
                    aria-label="Lines"
                    inputMode="numeric"
                    value={form.threshold}
                    onChange={(event) => change({ threshold: event.target.value })}
                    {...described("threshold")}
                  />
                </div>
                {reason("threshold")}
                {reason("comparison")}
              </div>
              <div className="lr-field">
                <label htmlFor={`${formId}-window`}>In the last</label>
                <select
                  id={`${formId}-window`}
                  value={form.windowMinutes}
                  onChange={(event) => change({ windowMinutes: Number(event.target.value) })}
                  {...described("windowMinutes")}
                >
                  {[...new Set([...windowChoices, form.windowMinutes])]
                    .sort((a, b) => a - b)
                    .map((minutes) => (
                      <option key={minutes} value={minutes}>
                        {formatMinutes(minutes)}
                      </option>
                    ))}
                </select>
                {reason("windowMinutes")}
              </div>
              <div className="lr-field">
                <label htmlFor={`${formId}-severity`}>
                  Level
                  <HelpTip label="Level">
                    {levels.map((level) => (
                      <span key={level.value} className="lr-level-help">
                        <b>{level.label}</b>: {level.means}{" "}
                      </span>
                    ))}
                  </HelpTip>
                </label>
                <select
                  id={`${formId}-severity`}
                  className={`lr-level ${toneOf[form.severity].tone}`}
                  value={form.severity}
                  onChange={(event) => change({ severity: event.target.value as LogRuleSeverity })}
                  {...described("severity")}
                >
                  {levels.map((level) => (
                    <option key={level.value} value={level.value}>
                      {level.label}
                    </option>
                  ))}
                </select>
                {reason("severity")}
              </div>
            </div>

            <div className="lr-pair">
              <div className="lr-field">
                <label htmlFor={`${formId}-subject`}>
                  On
                  <HelpTip label="On">
                    The service or host the alert is about: it shows on that page and on the map, and teams that see it
                    see the rule.
                  </HelpTip>
                </label>
                <div className="lr-when">
                  <select
                    aria-label="Kind"
                    value={form.subjectKind}
                    onChange={(event) => change({ subjectKind: event.target.value === "host" ? "host" : "service" })}
                  >
                    <option value="service">service</option>
                    <option value="host">host</option>
                  </select>
                  <input
                    id={`${formId}-subject`}
                    value={form.subjectName}
                    placeholder={form.subjectKind === "host" ? "web-01" : "billing"}
                    onChange={(event) => change({ subjectName: event.target.value })}
                    {...described("subjectName")}
                  />
                </div>
                {reason("subjectName")}
              </div>
              <div className="lr-field">
                <label htmlFor={`${formId}-environment`}>Environment</label>
                <select
                  id={`${formId}-environment`}
                  value={form.environment}
                  onChange={(event) => change({ environment: event.target.value })}
                  {...described("environment")}
                >
                  <option value="">Every environment</option>
                  {[...new Set([...environments, form.environment].filter(Boolean))].map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
                {reason("environment")}
              </div>
            </div>

            <fieldset className="lr-channels">
              <legend>
                Channels
                <HelpTip label="Channels">
                  None picked: every channel that wants the rule&apos;s level is told, as for the built-in rules. Pick
                  some to tell only those. Advice is never sent.
                </HelpTip>
              </legend>
              {channels === null ? (
                <p className="lr-fine">
                  {form.channels.length === 0
                    ? "Every channel that wants its level."
                    : `${form.channels.length} chosen channel${form.channels.length === 1 ? "" : "s"}.`}{" "}
                  Admins pick channels.
                </p>
              ) : channels.length === 0 ? (
                <p className="lr-fine">
                  No channel yet. <Link to="/settings?section=Notifications">Add one in Settings</Link>
                </p>
              ) : (
                <div className="lr-channel-list">
                  {channels.map((channel) => (
                    <label key={channel.id} className="lr-check">
                      <input
                        type="checkbox"
                        checked={form.channels.includes(channel.id)}
                        onChange={(event) =>
                          change({
                            channels: event.target.checked
                              ? [...form.channels, channel.id]
                              : form.channels.filter((one) => one !== channel.id),
                          })
                        }
                      />
                      {channel.name}
                      <small>{channel.kind}</small>
                    </label>
                  ))}
                </div>
              )}
              {reason("channels")}
            </fieldset>

            <div className="lr-field">
              <label htmlFor={`${formId}-meaning`}>
                What it means <small>(required)</small>
              </label>
              <textarea
                id={`${formId}-meaning`}
                rows={2}
                value={form.meaning}
                placeholder="Customers cannot pay: charges are being declined or failing."
                onChange={(event) => change({ meaning: event.target.value })}
                {...described("meaning")}
              />
              {reason("meaning")}
            </div>

            <div className="lr-field">
              <label htmlFor={`${formId}-fix`}>
                How to fix it <small>(required)</small>
              </label>
              <textarea
                id={`${formId}-fix`}
                rows={3}
                value={form.fix}
                placeholder="Open the lines; check the card provider's status page."
                onChange={(event) => change({ fix: event.target.value })}
                {...described("fix")}
              />
              {reason("fix")}
            </div>

            <label className="lr-check">
              <input
                type="checkbox"
                checked={form.enabled}
                onChange={(event) => change({ enabled: event.target.checked })}
              />
              On: Veyra counts its lines and checks it every 30 seconds
            </label>
          </fieldset>

          {error && (
            <p className="lr-error" role="alert">
              {error}
            </p>
          )}
          {saved && (
            <p className="lr-saved" role="status">
              {saved}
            </p>
          )}

          {mayEdit && (
            <div className="lr-actions">
              <button type="submit" className="button primary" disabled={busy}>
                {busy ? "Saving…" : "Save rule"}
              </button>
              <Link className="button quiet" to="/alerts">
                Cancel
              </Link>
              {rule &&
                (confirmDelete ? (
                  <span className="lr-delete">
                    Delete {rule.name}? Its open alert resolves.
                    <button type="button" className="button danger small" onClick={remove} disabled={busy}>
                      Delete
                    </button>
                    <button type="button" className="button quiet small" onClick={() => setConfirmDelete(false)}>
                      Keep it
                    </button>
                  </span>
                ) : (
                  <button type="button" className="button quiet small lr-delete" onClick={() => setConfirmDelete(true)}>
                    Delete rule
                  </button>
                ))}
            </div>
          )}
        </form>

        <div className="lr-side">
          <Preview form={form} state={preview} ready={ready} />
          <Cost used={used} isNew={isNew} rule={rule} />
          <InSimple form={form} rule={rule} ready={ready} />
        </div>
      </div>
    </main>
  );
}

/** The address's parameters with the shell's environment, when the address names none. */
function withEnvironment(params: URLSearchParams, environment: string | null): URLSearchParams {
  const next = new URLSearchParams(params);

  if (!next.has("environment") && environment) {
    next.set("environment", environment);
  }

  return next;
}

/** Props for {@link Preview}. */
interface PreviewProps {
  /** The rule as typed. */
  form: LogRuleForm;
  /** What the preview shows now. */
  state: PreviewState;
  /** The windows to draw: the newest answer, kept while the next one loads. */
  ready: LogWindows | null;
}

/**
 * The last 24 hours of the rule's query in windows of its length (ADR 0060 section 5): each window a bar, in the
 * level's colour where the rule would have alerted, the threshold drawn across, and each bar opening its lines.
 */
function Preview({ form, state, ready }: PreviewProps) {
  const threshold = thresholdOf(form);
  const tone = toneOf[form.severity];
  const minutes = ready ? Math.round(ready.windowSeconds / 60) : form.windowMinutes;
  const firings = ready ? firingsOf(ready) : [];
  const times = ready ? firingTimes(firings, ready.windowSeconds) : "";
  const lead = (moment: TimeMoment) => ({
    href: exploreWith("logs", {
      q: form.query.trim(),
      from: moment.at,
      to: moment.until,
      ...(form.environment.trim() ? { environment: form.environment.trim() } : {}),
    }),
    says: "Click to open the lines of this window",
  });

  return (
    <section
      className="lr-card lr-preview"
      aria-labelledby="lr-preview"
      aria-busy={state.kind === "loading"}
      data-assistant-part="preview"
    >
      <header>
        <h2 id="lr-preview" className="cap">
          Preview · last 24 h · {formatMinutes(minutes)} windows
        </h2>
        <HelpTip label="Preview">
          The lines your query matched in the last 24 hours, in windows of the rule&apos;s length. A bar in the
          level&apos;s colour is a window where the rule would have alerted; the dashed line is its count. Each bar
          opens its lines in Explore. It is counted as Explore counts, within the same budget.
        </HelpTip>
      </header>
      {state.kind === "idle" && (
        <p className="lr-fine">Type a query and a count to see how often it would have fired.</p>
      )}
      {state.kind === "refused" && <QueryRefused refusal={state.refusal} narrowHref={null} buttonClass="button" />}
      {state.kind === "failed" && (
        <p className="lr-error" role="alert">
          {state.message}
        </p>
      )}
      {ready && (state.kind === "ready" || state.kind === "loading") && (
        <>
          <TimeChart
            title={`Lines per ${formatMinutes(minutes)}, last 24 hours`}
            kind="bars"
            format={formatCount}
            height={150}
            series={[
              {
                name: "lines",
                color: "var(--accent)",
                points: ready.windows.map((window) => ({
                  at: window.start,
                  value: window.lines,
                  ...(window.passes ? { color: tone.color } : {}),
                })),
              },
            ]}
            guides={
              Number.isNaN(threshold) ? [] : [{ value: threshold, label: `threshold ${threshold}`, tone: tone.tone }]
            }
            moment={lead}
            momentWords={(moment) => {
              const window = ready.windows[moment.index];

              return `${formatClock(moment.at)}: ${formatLines(window?.lines ?? 0)}${window?.passes ? ", would alert" : ""}`;
            }}
          />
          <p className="lr-firings">
            <b>{firingSentence(ready)}</b>
            {times && <> · {times}</>}
            <span className="lr-fine"> · {formatLines(ready.lines)} in all · each bar opens its lines</span>
          </p>
        </>
      )}
    </section>
  );
}

/** Props for {@link Cost}. */
interface CostProps {
  /** How many rules there are and the most Veyra keeps, or null until read. */
  used: { count: number; limit: number } | null;
  /** Whether the rule is not saved yet, so it would add one. */
  isNew: boolean;
  /** The saved rule, for its version. */
  rule: LogRule | null;
}

/**
 * What the rule costs (ADR 0060): it is matched as lines are written and checked from a small count table, so a check
 * runs no query; the rules are bound by a setting.
 */
function Cost({ used, isNew, rule }: CostProps) {
  return (
    <section className="lr-card lr-cost advanced-only" aria-labelledby="lr-cost" data-assistant-part="cost">
      <header>
        <h2 id="lr-cost" className="cap">
          Cost
        </h2>
        <HelpTip label="Cost">
          A rule is matched against each line as it is written, after a quick test of its service and level, and counted
          per minute. Its check reads only those counts, so it costs the same however many lines arrive. The number of
          rules is bound by a setting Admins change on Settings → Alert rules.
        </HelpTip>
      </header>
      <p>
        <span className="lr-pill ok">✓ no query per check</span> counted as lines are written · checked every 30 seconds
        {used && (
          <>
            {" "}
            · {used.count + (isNew ? 1 : 0)} of {used.limit} rules
          </>
        )}
      </p>
      {rule && (
        <p className="lr-fine">
          Version {rule.version} since {new Date(rule.versionSince).toLocaleString()} · saved by {rule.updatedBy}
        </p>
      )}
    </section>
  );
}

/** Props for {@link InSimple}. */
interface InSimpleProps {
  /** The rule as typed. */
  form: LogRuleForm;
  /** The saved rule, for whether its alert is open. */
  rule: LogRule | null;
  /** The preview, for when it last would have fired. */
  ready: LogWindows | null;
}

/** How the rule reads in Simple: its name, whether its alert is open, and when it last fired. */
function InSimple({ form, rule, ready }: InSimpleProps) {
  const last = ready ? firingsOf(ready).at(-1) : undefined;
  const open = rule?.open ?? null;
  const level = alertSeverityOf(form.severity);

  return (
    <section className="lr-card lr-simple" aria-labelledby="lr-simple" data-assistant-part="simple">
      <header>
        <h2 id="lr-simple" className="cap">
          In Simple
        </h2>
        <HelpTip label="In Simple">
          How the Alerts screen&apos;s Simple view shows the rule: its name and whether its alert is open. While it is
          open, the alert says what it means and how to fix it, in your words.
        </HelpTip>
      </header>
      <p>
        {form.name.trim() || "Your rule"} ·{" "}
        {open ? (
          <span className={`lr-pill ${toneOf[form.severity].tone}`}>{open.toLowerCase()} open</span>
        ) : form.enabled ? (
          <span className="lr-pill ok">quiet</span>
        ) : (
          <span className="lr-pill">off</span>
        )}
        {last && <> · last would have fired {formatClock(last.from)}</>}
      </p>
      <p className="lr-fine">
        {level} when {comparisonWords(form)} {formatLines(Number.isNaN(thresholdOf(form)) ? 0 : thresholdOf(form))} in{" "}
        {formatMinutes(form.windowMinutes)}.
      </p>
    </section>
  );
}
