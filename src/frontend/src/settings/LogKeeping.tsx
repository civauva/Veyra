import { useCallback, useEffect, useId, useState, type FormEvent, type ReactNode } from "react";

import { api } from "../api/client";
import type { ExploreCount, LogDropRule, LogKeepRule, LogKeeping as Rules } from "../api/types";
import { useAdminOnly } from "../session/useAdminOnly";
import { HelpTip } from "../ui/HelpTip";
import { useViewMode } from "../ui/ViewToggle";
import { formatBytes } from "./LogProperties";
import { StateChip } from "./StateChip";

/** The message of anything thrown. */
function messageOf(failure: unknown): string {
  return failure instanceof Error ? failure.message : String(failure);
}

/** A count as the cards say it, with a plus when it stopped at its bound. */
function countText(count: ExploreCount): string {
  return `${count.count.toLocaleString("en")}${count.more ? "+" : ""}`;
}

/** What a rule's query matched over the last 24 hours, and the share of all lines that is. */
export interface RulePreview {
  /** The lines it matched. */
  count: ExploreCount;
  /** The share of all lines, 0 to 1, or null when no line arrived. */
  share: number | null;
}

/** The last 24 hours, as the count's window. */
function lastDay(): URLSearchParams {
  const to = new Date();
  const from = new Date(to.getTime() - 24 * 60 * 60 * 1000);

  return new URLSearchParams({ from: from.toISOString(), to: to.toISOString() });
}

/**
 * Counts what a query matched over the last 24 hours against all lines, so a rule says how much it drops or keeps
 * before it is saved (ADR 0060, section 7). The server counts; the share is the two counts divided.
 *
 * @param query - The rule's query.
 * @param signal - Cancels the counts.
 * @returns The preview.
 */
export async function previewRule(query: string, signal?: AbortSignal): Promise<RulePreview> {
  const matched = lastDay();
  matched.set("q", query);

  const [count, all] = await Promise.all([api.countLogs(matched, signal), api.countLogs(lastDay(), signal)]);

  return { count, share: all.count > 0 ? Math.min(1, count.count / all.count) : null };
}

/**
 * The previews of the saved rules, read again when the rules change.
 *
 * @param queries - The rules' queries.
 * @returns Each query's preview, once read.
 */
function usePreviews(queries: string[]): Record<string, RulePreview> {
  const key = queries.join("\n");
  const [previews, setPreviews] = useState<Record<string, RulePreview>>({});

  useEffect(() => {
    if (key === "") {
      return undefined;
    }

    const controller = new AbortController();

    for (const query of new Set(key.split("\n"))) {
      previewRule(query, controller.signal).then(
        (preview) => setPreviews((current) => ({ ...current, [query]: preview })),
        () => undefined,
      );
    }

    return () => controller.abort();
  }, [key]);

  return previews;
}

/**
 * What a rule's preview says: the lines it matched in a day and the space that is.
 *
 * @param preview - The preview, or undefined while it is read.
 * @param dailyBytes - The logs' size per day, or null when unknown.
 * @param space - What the space is called: "saves", or "keeps" with the extra days.
 * @param days - How many days the space counts: 1 for a drop rule, the extra days for a keep rule.
 * @returns The sentence.
 */
export function previewText(
  preview: RulePreview | undefined,
  dailyBytes: number | null,
  space: string,
  days: number,
): string {
  if (!preview) {
    return "Counting the last 24 hours…";
  }

  const lines = `Matched ${countText(preview.count)} lines in the last 24 hours`;

  if (preview.share === null || dailyBytes === null || days <= 0) {
    return `${lines}.`;
  }

  return `${lines}: ${space} about ${formatBytes(Math.round(preview.share * dailyBytes * days))}.`;
}

/**
 * Settings → Logs (ADR 0060, section 7): drop rules remove noisy lines as they arrive, before they are queued, and
 * keep rules keep some lines longer than every line is kept. Each rule says what it matched in the last 24 hours and
 * the space it saves or keeps. Only Admins read and change them, as they change what is stored for everyone.
 *
 * @returns The rules, inside the Settings screen's Logs page; nothing for a person who is not an Admin.
 */
export function LogKeeping() {
  const { mayChange } = useAdminOnly();
  const [mode] = useViewMode();
  const [rules, setRules] = useState<Rules | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    () =>
      api
        .logKeeping()
        .then((read) => {
          setRules(read);
          setError(null);
        })
        .catch((failure: unknown) => setError(messageOf(failure))),
    [],
  );

  useEffect(() => {
    if (mayChange) {
      void load();
    }
  }, [load, mayChange]);

  /** Saves the rules, then shows them as saved; a refusal says what is wrong above the cards. */
  async function save(run: () => Promise<Rules>): Promise<boolean> {
    setBusy(true);

    try {
      setRules(await run());
      setError(null);

      return true;
    } catch (failure) {
      setError(messageOf(failure));

      return false;
    } finally {
      setBusy(false);
    }
  }

  const previews = usePreviews([...(rules?.drop ?? []), ...(rules?.keep ?? [])].map((rule) => rule.query));

  if (!mayChange) {
    return null;
  }

  const saveDrop = (drop: LogDropRule[]) =>
    save(() => api.saveLogDropRules(drop.map(({ id, query, enabled }) => ({ id: id || null, query, enabled }))));
  const saveKeep = (keep: LogKeepRule[]) =>
    save(() => api.saveLogKeepRules(keep.map(({ id, query, days }) => ({ id: id || null, query, days }))));

  return (
    <div className="log-keeping" id="log-keeping" data-view={mode}>
      {error && (
        <p className="settings-error" role="alert">
          {error}
        </p>
      )}
      {rules && (
        <>
          <DropRules rules={rules} previews={previews} busy={busy} onSave={saveDrop} />
          <KeepRules rules={rules} previews={previews} busy={busy} onSave={saveKeep} />
        </>
      )}
    </div>
  );
}

/** Props for {@link DropRules} and {@link KeepRules}. */
interface RulesProps<Rule> {
  /** The rules and the retention. */
  rules: Rules;
  /** Each saved query's preview. */
  previews: Record<string, RulePreview>;
  /** Whether a save is running. */
  busy: boolean;
  /** Saves the rules; resolves whether it was saved. */
  onSave: (rules: Rule[]) => Promise<boolean>;
}

/** The drop rules: each with whether it is on, what it dropped in the last hour, and what it would save. */
function DropRules({ rules, previews, busy, onSave }: RulesProps<LogDropRule>) {
  const queryId = useId();
  const [query, setQuery] = useState("");
  const [removing, setRemoving] = useState<string | null>(null);
  const drop = rules.drop;
  const dropped = drop.reduce((sum, rule) => sum + rule.droppedLastHour, 0) + rules.droppedBelowLevelLastHour;

  function add(event: FormEvent) {
    event.preventDefault();
    void onSave([...drop, { id: "", query: query.trim(), enabled: true, droppedLastHour: 0 }]).then((saved) => {
      if (saved) {
        setQuery("");
      }
    });
  }

  return (
    <section className="log-keeping-part" aria-label="Drop rules">
      <div className="monitor-bar">
        <div className="monitor-kinds">
          <span className="monitor-kind on">
            Drop rules{" "}
            <small>
              {drop.length} of {rules.mostDropRules}
            </small>
          </span>
          <HelpTip label="Drop rules">
            A drop rule removes the lines its query matches as they arrive, before they are queued or stored, such as
            health checks or chatty debug lines. Senders are not told: their lines count as accepted. A dropped line
            cannot be searched, counted, or alerted on, so start a rule switched off and read what it would match. Each
            ingestion key can also drop lines below a lowest level, under Ingestion keys. Data flow counts what was
            dropped, per rule and key.
          </HelpTip>
        </div>
      </div>
      <p className="monitor-why">
        {drop.length === 0
          ? "No line is dropped by a rule: every line that arrives is stored."
          : `${dropped.toLocaleString("en")} lines dropped in the last hour, before they were stored.`}
      </p>
      {drop.map((rule, index) => (
        <article key={rule.id} className="monitor-card log-rule" aria-label={`Drop ${rule.query}`}>
          <div className="monitor-main">
            <b>
              <code>{rule.query}</code>{" "}
              {rule.enabled ? <StateChip label="On" tone="ok" /> : <StateChip label="Off" tone="wait" />}
            </b>
            <span className="monitor-meta">{rule.droppedLastHour.toLocaleString("en")} dropped in the last hour</span>
            <span className="monitor-why">
              {previewText(previews[rule.query], rules.dailyBytes, rule.enabled ? "saves" : "would save", 1)}
            </span>
          </div>
          <div className="monitor-actions">
            {removing === rule.id ? (
              <>
                <button
                  type="button"
                  className="button small danger"
                  disabled={busy}
                  onClick={() => void onSave(drop.filter((other) => other.id !== rule.id))}
                >
                  Remove the rule
                </button>
                <button type="button" className="button small quiet" onClick={() => setRemoving(null)}>
                  Keep
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="button small quiet"
                  disabled={busy}
                  onClick={() =>
                    void onSave(drop.map((other, at) => (at === index ? { ...other, enabled: !other.enabled } : other)))
                  }
                >
                  {rule.enabled ? "Switch off" : "Switch on"}
                </button>
                <button
                  type="button"
                  className="button small quiet"
                  disabled={busy}
                  onClick={() => setRemoving(rule.id)}
                >
                  Remove
                </button>
              </>
            )}
          </div>
        </article>
      ))}
      {drop.length < rules.mostDropRules && (
        <RuleForm
          label="Drop lines that match"
          inputId={queryId}
          query={query}
          placeholder="service:health-check AND level<=debug"
          busy={busy}
          submit="Add the rule"
          space={(preview) => previewText(preview, rules.dailyBytes, "would save", 1)}
          onQuery={setQuery}
          onSubmit={add}
        />
      )}
    </section>
  );
}

/** The keep rules, in order: each with its days, what it matched, and the space it keeps. */
function KeepRules({ rules, previews, busy, onSave }: RulesProps<LogKeepRule>) {
  const queryId = useId();
  const daysId = useId();
  const [query, setQuery] = useState("");
  const [days, setDays] = useState(90);
  const keep = rules.keep;

  function add(event: FormEvent) {
    event.preventDefault();
    void onSave([...keep, { id: "", query: query.trim(), days }]).then((saved) => {
      if (saved) {
        setQuery("");
      }
    });
  }

  function move(index: number, by: number) {
    const moved = [...keep];
    const [rule] = moved.splice(index, 1);

    if (!rule) {
      return;
    }

    moved.splice(index + by, 0, rule);
    void onSave(moved);
  }

  return (
    <section className="log-keeping-part" aria-label="Keep rules">
      <div className="monitor-bar">
        <div className="monitor-kinds">
          <span className="monitor-kind on">
            Keep rules{" "}
            <small>
              {keep.length} of {rules.mostKeepRules}
            </small>
          </span>
          <HelpTip label="Keep rules">
            Every line is kept for the days set under Settings → Data → Logs. A keep rule keeps the lines its query
            matches longer, from {rules.fewestKeepDays} to {rules.mostKeepDays} days, such as errors for a year. Before
            a day is removed, its matching lines are copied aside, a little at a time; a line takes the days of the
            first rule it matches, so order matters. Searches reach the kept lines when their range starts before the
            normal retention. Kept lines count toward the storage budget: over it, the oldest normal days go first, then
            the kept lines that would go first anyway.
          </HelpTip>
        </div>
      </div>
      <p className="monitor-why">
        {keep.length === 0
          ? `Every line is kept ${rules.retentionDays} days.`
          : `Every line is kept ${rules.retentionDays} days; lines a rule matches are kept longer.`}
      </p>
      {keep.map((rule, index) => (
        <article key={rule.id} className="monitor-card log-rule" aria-label={`Keep ${rule.query}`}>
          <div className="monitor-main">
            <b>
              <code>{rule.query}</code> <StateChip label={`${rule.days} days`} tone="ok" />
            </b>
            <span className="monitor-why">
              {previewText(previews[rule.query], rules.dailyBytes, "keeps", rule.days - rules.retentionDays)}
            </span>
          </div>
          <div className="monitor-actions">
            <button
              type="button"
              className="button small quiet"
              disabled={busy || index === 0}
              aria-label={`Move ${rule.query} up`}
              onClick={() => move(index, -1)}
            >
              Up
            </button>
            <button
              type="button"
              className="button small quiet"
              disabled={busy}
              onClick={() => void onSave(keep.filter((other) => other.id !== rule.id))}
            >
              Remove
            </button>
          </div>
        </article>
      ))}
      {keep.length < rules.mostKeepRules && (
        <RuleForm
          label="Keep lines that match"
          inputId={queryId}
          query={query}
          placeholder="level>=error"
          busy={busy}
          submit="Add the rule"
          space={(preview) => previewText(preview, rules.dailyBytes, "keeps", days - rules.retentionDays)}
          onQuery={setQuery}
          onSubmit={add}
        >
          <label className="monitor-field narrow" htmlFor={daysId}>
            <span>Days</span>
            <input
              id={daysId}
              type="number"
              min={rules.fewestKeepDays}
              max={rules.mostKeepDays}
              value={days}
              required
              onChange={(event) => setDays(Number(event.target.value))}
            />
          </label>
        </RuleForm>
      )}
    </section>
  );
}

/** Props for {@link RuleForm}. */
interface RuleFormProps {
  /** The query field's label. */
  label: string;
  /** The query field's id. */
  inputId: string;
  /** The query typed. */
  query: string;
  /** An example query. */
  placeholder: string;
  /** Whether a save is running. */
  busy: boolean;
  /** The submit button's text. */
  submit: string;
  /** What the preview says, from the counts. */
  space: (preview: RulePreview) => string;
  /** Changes the query typed. */
  onQuery: (query: string) => void;
  /** Adds the rule. */
  onSubmit: (event: FormEvent) => void;
  /** More fields, such as a keep rule's days. */
  children?: ReactNode;
}

/** A new rule's query, with Preview to count what it would match before adding it. */
function RuleForm({
  label,
  inputId,
  query,
  placeholder,
  busy,
  submit,
  space,
  onQuery,
  onSubmit,
  children,
}: RuleFormProps) {
  const [preview, setPreview] = useState<string | null>(null);

  function count() {
    setPreview("Counting the last 24 hours…");
    previewRule(query.trim()).then(
      (read) => setPreview(space(read)),
      (failure: unknown) => setPreview(messageOf(failure)),
    );
  }

  return (
    <form className="monitor-card log-property-add advanced-only" onSubmit={onSubmit}>
      <label className="monitor-field" htmlFor={inputId}>
        <span>{label}</span>
        <input
          id={inputId}
          value={query}
          required
          maxLength={1000}
          placeholder={placeholder}
          onChange={(event) => {
            onQuery(event.target.value);
            setPreview(null);
          }}
        />
      </label>
      {children}
      <button type="button" className="button" disabled={busy || query.trim() === ""} onClick={count}>
        Preview
      </button>
      <button type="submit" className="button primary" disabled={busy}>
        {submit}
      </button>
      {preview && (
        <p className="monitor-why" role="status">
          {preview}
        </p>
      )}
    </form>
  );
}
