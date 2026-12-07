import { useState, type ReactNode } from "react";

import type { LogQueryField, LogQueryTerm, LogSummary, Severity } from "../../api/types";
import { useShell } from "../../app/shellContext";
import { formatCount } from "../../logs/format";
import { levelName, levelWord, pickableLevels, severityOfWord } from "../../logs/levelWords";
import type { LogFilters } from "../../logs/logFilters";
import { addTerm, removeTerm, replaceTerm, termText } from "../../logs/queryText";
import type { QueryProblem } from "../../logs/useLogQueryTerms";
import type { LogSearch } from "../../logs/useLogSearch";
import type { useSavedViews } from "../../logs/useSavedViews";
import { shortCount } from "../../resources/resourceFormat";
import { useSensitiveShown } from "../../session/useSensitiveShown";
import { HelpTip } from "../../ui/HelpTip";
import { TimeChart, type LeadOf, type TimeMoment, type TimeSeries } from "../../ui/instruments";
import { ConsoleMenu } from "./ConsoleMenu";
import "./consoleLogs.css";

/** The colours of the levels, the same in the volume chart, the By level bars, and the table. */
const levelColor: Partial<Record<Severity, string>> = {
  Debug: "var(--faint)",
  Information: "var(--info-fg)",
  Warning: "var(--warning-fg)",
  Error: "var(--error-fg)",
  Fatal: "var(--error-fg)",
};

/** Props for {@link ConsoleLogs}. */
export interface ConsoleLogsProps {
  /** The lines and their counts, read once by Explore for every part of its Logs tab. */
  search: LogSearch;
  /** The filters from the address: the query, the time, and a line's surroundings. */
  filters: LogFilters;
  /** The query's terms as the server parsed them, for the chips. */
  terms: LogQueryTerm[];
  /**
   * Whether every term is ANDed plainly (ADR 0060). The chips show and edit only such a query: one with OR, NOT, or
   * comparisons is edited in the bar, where its shape shows. True when left out.
   */
  plain?: boolean;
  /**
   * Runs another query.
   *
   * @param next - The query.
   */
  run(next: string): void;
}

/**
 * Console's Log explorer (VEY-74, reference screenshot 6), what Advanced adds below the lines of Explore's Logs tab
 * (ADR 0058): the chips, which show the terms the server found and add or remove them, and the totals by level. Explore
 * draws the query bar, the saved views, the sentence, the volume, and the lines above it, and the time is the top
 * bar's.
 *
 * @param props - The search, the filters, the terms, and how to run another query.
 */
export function ConsoleLogs({ search, filters, terms, plain = true, run }: ConsoleLogsProps) {
  const { status } = useShell();
  const sensitive = useSensitiveShown();
  const query = filters.query;

  /** Puts a term in the place of the first one on the same field, or adds it. */
  function setTerm(field: LogQueryField, term: string) {
    const existing = terms.find((one) => one.field === field);

    run(existing ? replaceTerm(query, existing, term) : addTerm(query, term));
  }

  return (
    <div className="cn-logs">
      {plain ? (
        <Chips
          terms={terms}
          summary={search.summary}
          environment={status.environment}
          mayFilterAttributes={sensitive.requestDetails}
          onSet={setTerm}
          onAdd={(term) => run(addTerm(query, term))}
          onRemove={(term) => run(removeTerm(query, term))}
        />
      ) : (
        <p className="cn-chips-off">
          The query uses OR, NOT, comparisons, lists, or wildcards, so it is edited in the bar above, where its shape
          shows. The chips show a query whose terms are only joined with AND.
        </p>
      )}

      <ByLevel summary={search.summary} onPick={(level) => setTerm("level", termText("level", levelWord[level]))} />
    </div>
  );
}

/**
 * Says where and why the server could not parse the query.
 *
 * @param props.problem - What the server said, and where.
 */
export function QueryProblemLine({ problem }: { problem: QueryProblem }) {
  return (
    <p id="cn-query-problem" className="cn-query-problem" role="alert">
      ⚠ {problem.position === null ? "" : `At ${problem.position + 1}: `}
      {problem.message}
    </p>
  );
}

/** Props for {@link Chips}. */
interface ChipsProps {
  terms: LogQueryTerm[];
  summary: LogSummary | null;
  environment: string | null;
  /** Whether the person's teams show request details, so attributes may be filtered by (ADR 0047). */
  mayFilterAttributes: boolean;
  onSet(field: LogQueryField, term: string): void;
  onAdd(term: string): void;
  onRemove(term: LogQueryTerm): void;
}

/** The chips: each shows the term the server found for its field, offers values, and removes it with ×. */
function Chips({ terms, summary, environment, mayFilterAttributes, onSet, onAdd, onRemove }: ChipsProps) {
  const termOf = (field: LogQueryField) => terms.find((term) => term.field === field);
  const level = termOf("level");
  const levelValue = level
    ? `${levelName[severityOfWord(level.value) ?? "Information"]}${level.op === ">=" ? " +" : ""}`
    : "Any";
  const attributes = terms.filter((term) => term.field === "attribute");

  return (
    <div className="cn-chips" aria-label="Filters" role="group">
      <Chip name="Level" value={levelValue} term={level} onRemove={onRemove}>
        {(close) =>
          pickableLevels.map((severity) => (
            <button
              key={severity}
              type="button"
              className="cn-menu-option"
              onClick={() => {
                onSet("level", termText("level", levelWord[severity], ">="));
                close();
              }}
            >
              {levelName[severity]} or worse
            </button>
          ))
        }
      </Chip>
      <Chip name="Service" value={termOf("service")?.value ?? "All"} term={termOf("service")} onRemove={onRemove}>
        {(close) =>
          (summary?.services ?? []).slice(0, 12).map((service) => (
            <button
              key={service.name}
              type="button"
              className="cn-menu-option"
              onClick={() => {
                onSet("service", termText("service", service.name));
                close();
              }}
            >
              {service.name}
              <kbd>{shortCount(service.count)}</kbd>
            </button>
          ))
        }
      </Chip>
      <Chip
        name="Environment"
        value={termOf("environment")?.value ?? environment ?? "All"}
        term={termOf("environment")}
        onRemove={onRemove}
      >
        {(close) => (
          <TermForm
            label="Environment"
            field="environment"
            onAdd={(term) => onSet("environment", term)}
            close={close}
          />
        )}
      </Chip>
      <Chip name="Host" value={termOf("host")?.value ?? "All"} term={termOf("host")} onRemove={onRemove}>
        {(close) => <TermForm label="Host" field="host" onAdd={(term) => onSet("host", term)} close={close} />}
      </Chip>
      <Chip
        name="Trace"
        value={termOf("trace") ? `${termOf("trace")?.value.slice(0, 8)}…` : "Any"}
        term={termOf("trace")}
        onRemove={onRemove}
      >
        {(close) => <TermForm label="Trace ID" field="trace" onAdd={(term) => onSet("trace", term)} close={close} />}
      </Chip>
      {attributes.map((term) => (
        <span key={`${term.start}`} className="cn-chip on">
          {term.key}: <b>{term.value}</b>
          <button type="button" className="cn-chip-x" aria-label={`Remove ${term.key}`} onClick={() => onRemove(term)}>
            ×
          </button>
        </span>
      ))}
      {mayFilterAttributes && (
        <ConsoleMenu button={<>+ Attribute</>} buttonClass="cn-chip add" menuLabel="Add an attribute filter">
          {(close) => <AttributeForm onAdd={onAdd} close={close} />}
        </ConsoleMenu>
      )}
      <span className="cn-chips-note">Time from the top bar · counts and order from the server</span>
    </div>
  );
}

/** Props for {@link Chip}. */
interface ChipProps {
  name: string;
  value: string;
  term: LogQueryTerm | undefined;
  onRemove(term: LogQueryTerm): void;
  children(close: () => void): ReactNode;
}

/** One chip: its field and value, a menu of values, and × while the query has a term on its field. */
function Chip({ name, value, term, onRemove, children }: ChipProps) {
  return (
    <span className={term ? "cn-chip-wrap on" : "cn-chip-wrap"}>
      <ConsoleMenu
        button={
          <>
            {name}: <b>{value}</b>
          </>
        }
        buttonClass={term ? "cn-chip on" : "cn-chip"}
        menuLabel={name}
      >
        {children}
      </ConsoleMenu>
      {term && (
        <button
          type="button"
          className="cn-chip-x"
          aria-label={`Remove the ${name.toLowerCase()} filter`}
          onClick={() => onRemove(term)}
        >
          ×
        </button>
      )}
    </span>
  );
}

/** A value typed into a chip's menu. */
function TermForm({
  label,
  field,
  onAdd,
  close,
}: {
  label: string;
  field: LogQueryField;
  onAdd(term: string): void;
  close(): void;
}) {
  const [value, setValue] = useState("");

  return (
    <form
      className="cn-menu-form"
      onSubmit={(event) => {
        event.preventDefault();

        if (value.trim()) {
          onAdd(termText(field, value.trim()));
          close();
        }
      }}
    >
      <label>
        {label}
        <input value={value} onChange={(event) => setValue(event.target.value)} />
      </label>
      <button type="submit" className="cn-button" disabled={!value.trim()}>
        Filter
      </button>
    </form>
  );
}

/** An attribute's name and value, typed into the + Attribute menu. */
function AttributeForm({ onAdd, close }: { onAdd(term: string): void; close(): void }) {
  const [key, setKey] = useState("");
  const [value, setValue] = useState("");
  const ready = /^[\w.\-/]+$/.test(key.trim()) && value.trim() !== "";

  return (
    <form
      className="cn-menu-form"
      onSubmit={(event) => {
        event.preventDefault();

        if (ready) {
          onAdd(termText("attribute", value.trim(), ":", key.trim()));
          close();
        }
      }}
    >
      <label>
        Attribute
        <input value={key} placeholder="http.route" onChange={(event) => setKey(event.target.value)} />
      </label>
      <label>
        Value
        <input value={value} placeholder="/orders" onChange={(event) => setValue(event.target.value)} />
      </label>
      <button type="submit" className="cn-button" disabled={!ready}>
        Filter
      </button>
    </form>
  );
}

/** Props for {@link ViewsMenu}. */
export interface ViewsMenuProps {
  /** The person's own views and those others shared; null before they arrive. */
  views: ReturnType<typeof useSavedViews>["views"];
  /** The open view's ID, or null. */
  current: string | null;
  /** Runs a view's query. */
  onOpen(query: string): void;
  /** Deletes one of the person's views; left out during a preview, so none shows a delete button. */
  onDelete?(id: string): void;
}

/**
 * The saved views: one's own, then those others shared. Opening one runs its query in the top bar's range.
 *
 * @param props - The views, the open one, and what opening or deleting one does.
 */
export function ViewsMenu({ views, current, onOpen, onDelete }: ViewsMenuProps) {
  const mine = (views ?? []).filter((view) => view.mine);
  const shared = (views ?? []).filter((view) => !view.mine);
  const currentName = views?.find((view) => view.id === current)?.name;

  return (
    <ConsoleMenu
      button={
        <>
          View: <b>{currentName ?? "none"}</b> ▾
        </>
      }
      buttonClass="cn-button cn-views"
      menuLabel="Saved views"
      menuClass="cn-menu-views"
    >
      {(close) => (
        <>
          <p className="cn-menu-cap">My views</p>
          {mine.length === 0 && <p className="cn-menu-note">None yet. Save the current query to keep it.</p>}
          {mine.map((view) => (
            <div key={view.id} className="cn-view-row">
              <button
                type="button"
                className="cn-menu-option"
                aria-pressed={view.id === current}
                onClick={() => {
                  onOpen(view.query);
                  close();
                }}
              >
                {view.name}
                {view.shared && <kbd>shared</kbd>}
              </button>
              {onDelete && (
                <button
                  type="button"
                  className="cn-view-delete"
                  aria-label={`Delete ${view.name}`}
                  onClick={() => onDelete(view.id)}
                >
                  ×
                </button>
              )}
            </div>
          ))}
          <p className="cn-menu-cap">Shared with everyone</p>
          {shared.length === 0 && <p className="cn-menu-note">No one shared a view yet.</p>}
          {shared.map((view) => (
            <button
              key={view.id}
              type="button"
              className="cn-menu-option"
              aria-pressed={view.id === current}
              onClick={() => {
                onOpen(view.query);
                close();
              }}
            >
              {view.name}
              <kbd>{view.ownerName ?? "someone"}</kbd>
            </button>
          ))}
          <p className="cn-menu-note">A view keeps the query, not the time range.</p>
        </>
      )}
    </ConsoleMenu>
  );
}

/**
 * Saves the current query as a view, with a name and whether everyone may open it.
 *
 * @param props.query - The query to save.
 * @param props.onSave - Saves it.
 */
export function SaveViewMenu({ query, onSave }: { query: string; onSave: ReturnType<typeof useSavedViews>["save"] }) {
  return (
    <ConsoleMenu button={<>Save view</>} buttonClass="cn-button" menuLabel="Save view" menuClass="cn-menu-views">
      {(close) => <SaveViewForm query={query} onSave={onSave} close={close} />}
    </ConsoleMenu>
  );
}

/** The form inside {@link SaveViewMenu}. */
function SaveViewForm({
  query,
  onSave,
  close,
}: {
  query: string;
  onSave: ReturnType<typeof useSavedViews>["save"];
  close(): void;
}) {
  const [name, setName] = useState("");
  const [shared, setShared] = useState(false);
  const [saving, setSaving] = useState(false);
  const ready = name.trim().length > 0 && name.trim().length <= 80 && query.trim() !== "";

  return (
    <form
      className="cn-menu-form"
      onSubmit={(event) => {
        event.preventDefault();

        if (!ready) {
          return;
        }

        setSaving(true);
        void onSave({ name: name.trim(), query: query.trim(), shared }).then((saved) => {
          setSaving(false);

          if (saved) {
            close();
          }
        });
      }}
    >
      {query.trim() === "" && <p className="cn-menu-note">Run a query first; a view keeps its query.</p>}
      <label>
        Name
        <input value={name} maxLength={80} onChange={(event) => setName(event.target.value)} />
      </label>
      <label className="cn-check">
        <input type="checkbox" checked={shared} onChange={(event) => setShared(event.target.checked)} />
        Share with everyone
      </label>
      <button type="submit" className="cn-button primary" disabled={!ready || saving}>
        {saving ? "Saving…" : "Save"}
      </button>
    </form>
  );
}

/** Props for {@link Volume}. */
export interface VolumeProps {
  /** The counts, or null before they arrive. */
  summary: LogSummary | null;
  /** Where a bar leads: its slice of the window, with the query kept; null for a bar that leads nowhere. */
  slice: LeadOf<TimeMoment>;
}

/**
 * The volume over the window on the shared time chart (ADR 0058), stacked by level: debug, info, warning, and error
 * with fatal on top. The legend says each level's total of the window, as the server added it up. Each bar is a link
 * to its slice, so the pointer and the keyboard open it alike, and Back widens it again.
 *
 * @param props - The counts and where a bar leads.
 */
export function Volume({ summary, slice }: VolumeProps) {
  const buckets = summary?.buckets ?? [];
  const count = (bucket: { levels?: Partial<Record<Severity, number>> }, levels: Severity[]) =>
    levels.reduce((sum, level) => sum + (bucket.levels?.[level] ?? 0), 0);
  const hasLevels = buckets.some((bucket) => bucket.levels);
  const layer = (
    name: string,
    color: string,
    value: (bucket: LogSummary["buckets"][number]) => number,
    total: number,
  ) => ({
    name,
    color,
    points: buckets.map((bucket) => ({ at: bucket.start, value: value(bucket) })),
    latest: total,
  });
  const series: TimeSeries[] = !summary
    ? []
    : hasLevels
      ? [
          layer(
            "Debug",
            levelColor.Debug ?? "",
            (b) => count(b, ["Trace", "Debug"]),
            count(summary, ["Trace", "Debug"]),
          ),
          layer(
            "Info",
            levelColor.Information ?? "",
            (b) => count(b, ["Information", "Unspecified"]),
            count(summary, ["Information", "Unspecified"]),
          ),
          layer("Warning", levelColor.Warning ?? "", (b) => count(b, ["Warning"]), count(summary, ["Warning"])),
          layer(
            "Error and fatal",
            levelColor.Error ?? "",
            (b) => count(b, ["Error", "Fatal"]),
            count(summary, ["Error", "Fatal"]),
          ),
        ]
      : [
          layer("Below error", "var(--info-fg)", (b) => b.total - b.errors, summary.total - summary.errors),
          layer("Error and fatal", "var(--error-fg)", (b) => b.errors, summary.errors),
        ];

  return (
    <section className="cn-card" aria-labelledby="cn-logs-volume">
      <header>
        <h2 id="cn-logs-volume">Log volume</h2>
        <HelpTip label="Log volume">
          How many matching records arrived in each step of the top bar&apos;s range, stacked by level: debug, info,
          warning, and error with fatal on top. The server counts them, and the legend says each level&apos;s total.
          Point at a bar, or Tab to the chart and use the arrows, for its counts. Click a bar, or press Enter, to show
          only that slice; Back widens it again.
        </HelpTip>
        <span className="cn-meta">
          {summary ? `${formatCount(summary.total)} events · per ${stepWords(summary.bucketSeconds)}` : "Counting…"}
        </span>
      </header>
      {buckets.length > 0 && (
        <div className="cn-logs-bars">
          <TimeChart
            title="Log volume by level"
            kind="bars"
            series={series}
            format={formatCount}
            height={160}
            tallest={260}
            moment={slice}
          />
        </div>
      )}
    </section>
  );
}

/** The step of the volume chart in words. */
function stepWords(seconds: number): string {
  return seconds % 3600 === 0 ? `${seconds / 3600} h` : seconds % 60 === 0 ? `${seconds / 60} min` : `${seconds} s`;
}

/** The totals of the window per level; a click filters by that level. */
function ByLevel({ summary, onPick }: { summary: LogSummary | null; onPick(level: Severity): void }) {
  const counts = pickableLevels.map((level) => [level, summary?.levels?.[level] ?? 0] as const);
  const most = Math.max(1, ...counts.map(([, count]) => count));

  return (
    <section className="cn-card" aria-labelledby="cn-logs-levels">
      <header>
        <h2 id="cn-logs-levels">By level</h2>
        <HelpTip label="By level">
          How many matching records of the range each level has, counted by the server. Choose a level to show only its
          records.
        </HelpTip>
        <span className="cn-meta">Choose one to filter</span>
      </header>
      <div className="cn-levels">
        {counts.map(([level, count]) => (
          <button key={level} type="button" className="cn-level-row" onClick={() => onPick(level)}>
            <span>
              <b>{levelName[level]}</b>
              <span className="mono">{summary?.levels ? shortCount(count) : "—"}</span>
            </span>
            <span className="cn-level-bar" aria-hidden="true">
              <i
                style={{
                  width: `${Math.max(count > 0 ? 0.8 : 0, (count / most) * 100)}%`,
                  background: levelColor[level],
                }}
              />
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}
