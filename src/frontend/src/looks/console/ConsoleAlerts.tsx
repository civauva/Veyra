import { useEffect, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router";

import { formatDuration } from "../../alerts/alertFormat";
import { alertLevels, levelMeaning, levelTone } from "../../alerts/alertLevels";
import { thingOf } from "../../alerts/alertLeads";
import { alertFixPath, rulePath } from "../../alerts/rulePath";
import { daysOfWindow, dayWords, readQuery, stateCount, summarySentence, writeQuery } from "../../alerts/alertQuery";
import {
  alertTitle,
  formatMeasure,
  formatThreshold,
  ruleMeasures,
  ruleName,
  ruleOrder,
  subjectLabel,
} from "../../alerts/ruleWords";
import { IgnoreMenu } from "../../alerts/IgnoreMenu";
import { LevelMark } from "../../alerts/LevelMark";
import { LogRulesCard } from "../../alerts/LogRulesCard";
import { useAlertHistory } from "../../alerts/useAlertHistory";
import { useAssistantPage } from "../../assistant";
import type { AlertListItem, AlertQuery, AlertRule, AlertSeverity, AlertSummary } from "../../api/types";

/** One built-in rule of the summary, with its thresholds and how many alerts it raised. */
type RuleCount = AlertSummary["rules"][number];
import { useShell } from "../../app/shellContext";
import { timeSearch } from "../../app/time";
import { formatClock, formatCount } from "../../logs/format";
import { useMayEdit } from "../../session/useMayEdit";
import { carryTime } from "../../time/carryTime";
import { instantOfLocalDay, localDay, localDayName, shiftDay } from "../../time/zone";
import { HelpTip } from "../../ui/HelpTip";
import { DataTable, PickChip, TimeChart, type LeadOf, type TableColumn, type TimeMoment } from "../../ui/instruments";
import { ScreenBar } from "../../ui/ScreenBar";
import { useViewMode } from "../../ui/ViewToggle";
import { alertsAssistant } from "./ConsoleAlerts.assistant";

/** How many alerts Simple lists (ADR 0058: Simple is short); the server sends no more. */
const simpleRows = 5;

/**
 * Console's Alerts screen (VEY-69): the same alerts and filters as every look (`alerts/alertQuery.ts`,
 * `useAlertHistory`), drawn as an operations console instead of a weather report, on the shared instruments
 * (ADR 0058). Figures for the period, the alerts of each day as bars, the list as a table at the full width, and in
 * Advanced the built-in rules as cards under it (VEY-219). A day's bar lists that day's alerts below, with a chip that clears it; the pick is in the address
 * and the server filters the list. The period is the top bar's range in whole days, at least one, so the screen has no
 * period choice of its own. Simple lists the newest five.
 */
export function ConsoleAlerts() {
  const [viewMode, setViewMode] = useViewMode();
  const advanced = viewMode === "advanced";
  const [params, setParams] = useSearchParams();
  const { status, time } = useShell();
  const filters = readQuery(params);
  const query: AlertQuery = {
    ...filters,
    days: time ? daysOfWindow(time.window()) : filters.days,
    environment: status.environment,
    ...(advanced ? {} : { limit: simpleRows }),
  };
  const history = useAlertHistory(query);
  const [text, setText] = useState(query.text);
  const summary = history.summary;
  const picked = summary?.days.find((day) => day.date === query.day) ?? null;

  useAssistantPage(alertsAssistant, summary ?? null, null);

  // Typing waits a moment before it filters, so every key does not start a request.
  useEffect(() => {
    if (text === query.text) {
      return undefined;
    }

    const timer = window.setTimeout(() => change({ text }), 300);

    return () => window.clearTimeout(timer);
  });

  // The filters change; the top bar's range stays in the address as it is, and the days follow from it.
  function change(next: Partial<AlertQuery>) {
    const written = writeQuery({ ...query, ...next, days: filters.days });

    for (const [key, value] of new URLSearchParams(time ? timeSearch(time.choice) : "")) {
      written.set(key, value);
    }

    setParams(written, { replace: true });
  }

  /** The address of a day's slice: this screen as it is, with the day picked (ADR 0058). */
  function dayHref(day: string): string {
    const next = new URLSearchParams(params);

    next.set("day", day);

    return `/alerts?${next.toString()}`;
  }

  const dayChip = query.day ? (
    <PickChip label={dayWords(query.day, picked ? picked.count : null)} onClear={() => change({ day: undefined })} />
  ) : null;

  return (
    <main className="cn-screen" data-view={viewMode}>
      <ScreenBar trail={[{ label: "Alerts" }]} view />
      <header className="cn-head" data-assistant-part="state">
        <div>
          <h1>
            Alerts
            {summary && summary.open > 0 && (
              <span className={`cn-pill ${openTone(summary) ?? "advice"}`}>{summary.open} open</span>
            )}
          </h1>
          <p>{summary ? summarySentence(summary, query.days) : "Reading the alerts…"}</p>
        </div>
      </header>

      {history.error && (
        <p className="cn-error" role="alert">
          Could not refresh: {history.error}
        </p>
      )}

      {summary && (
        <Figures
          summary={summary}
          days={query.days}
          picked={query.day ?? null}
          dayHref={dayHref}
          chip={dayChip}
          onState={(state) => change({ state, day: undefined })}
        />
      )}

      <section className="cn-card" aria-labelledby="cn-alert-list" data-assistant-part="list">
        <header>
          <h2 id="cn-alert-list">{query.day ? "Alerts of the day" : "Alert list"}</h2>
          <HelpTip label="Alert list">
            Every alert of the period, newest first, or the alerts that opened on the day picked on the chart. Open one
            for what it means, how to fix it, its chart, and its timeline; its service, host, or server opens its own
            page. The server filters the list; Simple shows the newest five.
          </HelpTip>
          {dayChip}
        </header>
        <div className="cn-filters" data-assistant-part="filters">
          <div className="cn-seg" role="group" aria-label="State">
            {(["open", "resolved", "all"] as const).map((state) => (
              <button key={state} type="button" aria-pressed={query.state === state} onClick={() => change({ state })}>
                {state === "open" ? "Open" : state === "resolved" ? "Resolved" : "All"}
                {summary && <em>{stateCount(summary, state)}</em>}
              </button>
            ))}
          </div>
          <div className="cn-seg" role="group" aria-label="Level">
            <button
              type="button"
              aria-pressed={query.severity === undefined}
              onClick={() => change({ severity: undefined })}
            >
              Every level
            </button>
            {alertLevels.map((level) => (
              <button
                key={level}
                type="button"
                aria-pressed={query.severity === level}
                title={levelMeaning(level)}
                onClick={() => change({ severity: level })}
              >
                <i className={`cn-level-dot ${levelTone(level)}`} aria-hidden="true" />
                {level}
              </button>
            ))}
          </div>
          <label className="cn-filter advanced-only">
            <span>Rule:</span>
            <select
              value={query.rules[0] ?? ""}
              onChange={(event) => change({ rules: event.target.value ? [event.target.value as AlertRule] : [] })}
            >
              <option value="">Any</option>
              {ruleOrder.map((rule) => (
                <option key={rule} value={rule}>
                  {ruleName(rule)}
                  {summary ? ` (${summary.rules.find((one) => one.rule === rule)?.count ?? 0})` : ""}
                </option>
              ))}
            </select>
          </label>
          <input
            type="search"
            className="cn-find advanced-only"
            aria-label="Service, host, or disk"
            placeholder="Service, host, or disk"
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
        </div>
        <AlertTable
          items={history.items}
          now={summary ? new Date(summary.to) : null}
          advanced={advanced}
          empty={query.day ? "No alert of these filters opened on this day." : "No alert matches these filters."}
        />
        {/* Simple keeps to the newest few; the rest, page by page, are in Advanced. */}
        {history.hasMore && !advanced && (
          <footer>
            The newest {simpleRows}.{" "}
            <button type="button" className="link-button" onClick={() => setViewMode("advanced")}>
              All of them in the Advanced view
            </button>
          </footer>
        )}
        {history.hasMore && advanced && (
          <footer>
            <button type="button" className="link-button" onClick={history.loadMore} disabled={history.loadingMore}>
              {history.loadingMore ? "Loading…" : "Show older alerts"}
            </button>
          </footer>
        )}
      </section>
      {summary && advanced && <Rules summary={summary} />}
      {advanced && (
        <div className="as-part-frame" data-assistant-part="log-rules">
          <LogRulesCard className="cn-card" />
        </div>
      )}
    </main>
  );
}

/** Props for {@link Figures}. */
interface FiguresProps {
  /** The counts of the period. */
  summary: AlertSummary;
  /** The period, in days. */
  days: number;
  /** The day picked, as `2026-11-10`, or null. */
  picked: string | null;
  /** The address of a day's slice. */
  dayHref(day: string): string;
  /** The chip of the day picked, which clears it, or null. */
  chip: ReactNode;
  /**
   * Shows the alerts behind a figure: the list's filter it sets (VEY-82).
   *
   * @param state - The state the figure stands for.
   */
  onState(state: "open" | "resolved" | "all"): void;
}

/**
 * The tone of the open alerts: red with any critical open, amber with any warning, none otherwise, as advice counts
 * against nothing (ADR 0061).
 */
function openTone(summary: AlertSummary): "bad" | "warn" | undefined {
  return summary.openCriticals > 0 ? "bad" : summary.openWarnings > 0 ? "warn" : undefined;
}

/** The figures of the period and the alerts of each day, as bars that each list their day's alerts. */
function Figures({ summary, days, picked, dayHref, chip, onState }: FiguresProps) {
  const moments = summary.days.map((day) => new Date(instantOfLocalDay(day.date)).toISOString());
  const day: LeadOf<TimeMoment> = (moment) => {
    const one = summary.days[moment.index];

    return one && one.count > 0 ? { href: dayHref(one.date), says: "Click to list that day's alerts" } : null;
  };
  const pick = picked
    ? {
        from: new Date(instantOfLocalDay(picked)).toISOString(),
        to: new Date(instantOfLocalDay(shiftDay(picked, 1))).toISOString(),
      }
    : null;

  return (
    // One compact band (VEY-83): the four figures beside the alerts of each day, as tall as their content.
    <div className="cn-card cn-band">
      <section className="cn-band-figures" aria-label="Figures" data-assistant-part="figures">
        <Figure
          label="Open now"
          onOpen={() => onState("open")}
          value={summary.open}
          detail={`${summary.openCriticals} critical · ${summary.openWarnings} warning · ${summary.openAdvice} advice`}
          tone={openTone(summary)}
          help="Alerts open now, by level. Red is critical: act now, channels are told at once. Amber is warning: it needs care, but nobody is harmed if it waits a day. Blue is advice: a recommendation, never sent."
        />
        <Figure
          label={days === 1 ? "Last day" : `Last ${days} days`}
          onOpen={() => onState("all")}
          value={summary.total}
          detail={`${summary.criticals} reached critical`}
          help="Every alert open at some time in the period, and how many of them reached critical."
        />
        <Figure
          label="Resolved"
          onOpen={() => onState("resolved")}
          value={summary.resolved}
          detail="closed by their rules"
          help="Alerts of the period that closed: their rule saw the measure back under its threshold."
        />
        <Figure
          label="Median time open"
          onOpen={() => onState("resolved")}
          value={summary.medianSeconds === null ? "—" : formatDuration(summary.medianSeconds * 1000)}
          detail="from open to resolved"
          help="Half of the resolved alerts closed faster than this."
        />
      </section>
      <section className="cn-band-chart" aria-labelledby="cn-alert-days" data-assistant-part="days">
        <header>
          <h2 id="cn-alert-days">Alerts per day</h2>
          <HelpTip label="Alerts per day">
            How many alerts opened on each day of the period, in red when one of them reached critical, in amber when
            the worst was a warning, and in blue when only advice opened. Alerts opened before the period count on its
            first day. A day&apos;s bar lists its alerts below; the chip clears it.
          </HelpTip>
          {chip}
        </header>
        <TimeChart
          title={days === 1 ? "Alerts per day, last day" : `Alerts per day, last ${days} days`}
          kind="bars"
          format={formatCount}
          series={[
            {
              name: "with a critical alert",
              color: "var(--error-fg)",
              points: summary.days.map((one, index) => ({
                at: moments[index] ?? one.date,
                value: one.worst === "Critical" ? one.count : 0,
              })),
            },
            {
              name: "worst a warning",
              color: "var(--warning-fg)",
              points: summary.days.map((one, index) => ({
                at: moments[index] ?? one.date,
                value: one.worst === "Warning" ? one.count : 0,
              })),
            },
            {
              name: "advice only",
              color: "var(--advice-fg)",
              points: summary.days.map((one, index) => ({
                at: moments[index] ?? one.date,
                value: one.worst === "Advice" ? one.count : 0,
              })),
            },
          ]}
          moment={day}
          pick={pick}
          height={110}
        />
      </section>
    </div>
  );
}

/** Props for one figure. */
interface FigureProps {
  label: string;
  /** Shows the alerts behind the figure: the list's filter it sets (VEY-82). */
  onOpen(): void;
  value: ReactNode;
  detail: string;
  help: string;
  tone?: "warn" | "bad";
}

/** One figure: its name with its question mark, the figure, and a line under it. The whole tile shows its alerts. */
function Figure({ label, onOpen, value, detail, help, tone }: FigureProps) {
  return (
    <div className={["cn-figure", tone].filter(Boolean).join(" ")} data-figure>
      <div className="cn-figure-name">
        <button type="button" className="cn-figure-link" onClick={onOpen}>
          {label}
        </button>
        <HelpTip label={label}>{help}</HelpTip>
      </div>
      <div className="cn-figure-value">{value}</div>
      <div className="cn-figure-detail">{detail}</div>
    </div>
  );
}

/** Props for {@link AlertTable}. */
interface AlertTableProps {
  /** The alerts, newest first as the server sent them; null before they arrive. */
  items: AlertListItem[] | null;
  /** The summary's now, for open alerts' ends and day names. */
  now: Date | null;
  /** Whether the Advanced view shows its columns: the rule and how long each lasted. */
  advanced: boolean;
  /** What shows when no alert matches. */
  empty: string;
}

/**
 * The alerts as the shared table (ADR 0058), newest first as the server sent them. A row opens the alert; its
 * severity opens what it means and how to fix it, its subject opens the thing's page, and its rule the rule's page.
 */
function AlertTable({ items, now, advanced, empty }: AlertTableProps) {
  // Editors and Admins get a column of bell-off buttons on the open alerts (ADR 0031).
  const mayEdit = useMayEdit("alerts");
  const [params] = useSearchParams();

  if (items === null) {
    return <p className="cn-empty">Reading the alerts…</p>;
  }

  const endOf = (item: AlertListItem) => item.resolvedAt ?? now?.toISOString() ?? item.updatedAt;
  const columns: TableColumn<AlertListItem>[] = [
    {
      key: "severity",
      title: "Level",
      cell: (item) => (
        <span data-controls="">
          <Link className="cn-alert-level" to={alertFixPath(item.id)} title="What it means and how to fix it">
            <LevelMark level={item.worst} />
            <span className="cn-alert-level-word">{item.worst}</span>
          </Link>
        </span>
      ),
    },
    {
      key: "alert",
      title: "Alert",
      main: true,
      cell: (item) => (
        <>
          <span className="cn-table-name">
            {alertTitle(
              item.rule,
              item.block,
              item.resolvedAt === null ? item.value : item.peak,
              item.resolvedAt !== null,
            )}
          </span>
          <small className="cn-table-sub">
            {item.block.kind} · {item.environment ?? "no environment"}
          </small>
        </>
      ),
    },
    {
      key: "subject",
      title: "About",
      priority: 2,
      cell: (item) => (
        <span data-controls="">
          <Link className="cn-cell-link" to={carryTime(thingOf(item.block), params)}>
            {subjectLabel(item.block)}
          </Link>
        </span>
      ),
    },
    ...(advanced
      ? [
          {
            key: "rule",
            title: "Rule",
            priority: 3 as const,
            cell: (item: AlertListItem) => (
              <span data-controls="">
                <Link className="cn-cell-link" to={rulePath(item.rule)}>
                  {ruleName(item.rule)}
                </Link>
              </span>
            ),
          },
        ]
      : []),
    { key: "worst", title: "Worst", align: "end", cell: (item) => formatMeasure(item.rule, item.peak) },
    {
      key: "open",
      title: "Open",
      priority: 2,
      cell: (item) => (
        <>
          {localDayName(localDay(item.openedAt), now ?? new Date(0))} {formatClock(item.openedAt)} –{" "}
          {item.resolvedAt === null ? <b className="cn-open">now</b> : formatClock(endOf(item))}
        </>
      ),
    },
    ...(advanced
      ? [
          {
            key: "lasted",
            title: "Lasted",
            align: "end" as const,
            priority: 3 as const,
            cell: (item: AlertListItem) => formatDuration(Date.parse(endOf(item)) - Date.parse(item.openedAt)),
          },
        ]
      : []),
    ...(mayEdit
      ? [
          {
            key: "ignore",
            title: "Ignore",
            cell: (item: AlertListItem) =>
              item.resolvedAt === null ? (
                <span data-controls="" className="cn-ignore-col">
                  <IgnoreMenu
                    line={{ rule: item.rule, kind: item.block.kind, name: item.block.name, part: item.block.part }}
                  />
                </span>
              ) : null,
          },
        ]
      : []),
  ];

  return (
    <DataTable
      label="Alerts"
      columns={columns.map((column) => ({ ...column, sortable: false }))}
      rows={items}
      rowKey={(item) => item.id}
      row={(item) => ({
        href: carryTime(`/alerts/${encodeURIComponent(item.id)}`, params),
        says: "Click to open the alert",
      })}
      sort={null}
      empty={empty}
    />
  );
}

/** One step of a rule's scale: fine below its mildest level, then each level it has, from the mildest to the worst. */
interface RuleStep {
  /** The step's level, or fine for where the rule raises nothing. */
  level: "fine" | AlertSeverity;
  /** The threshold where the step starts, as the rule writes it; null for fine. */
  threshold: string | null;
  /** The share of the scale the step spans, in percent to one decimal, as its values span them. */
  share: number;
}

/**
 * The steps of a rule's scale, fine first and critical last, each as wide as the values it spans (VEY-219). A measure
 * that grows worse as it rises runs from 0 to as far past the worst level as that lies past the one before it; one
 * that grows worse as it falls, as the days until a disk is full, runs from as far before the mildest level down to 0.
 * A share stops at 100%.
 */
function stepsOf(rule: RuleCount): RuleStep[] {
  const levels = (
    [
      ["Advice", rule.adviceThreshold],
      ["Warning", rule.warningThreshold],
      ["Critical", rule.criticalThreshold],
    ] as const
  ).flatMap(([level, value]) => (value === null ? [] : [{ level, value }]));
  const values = levels.map((step) => step.value);
  const first = values[0] ?? 0;
  const last = values.at(-1) ?? 0;
  const before = values.at(-2) ?? 0;
  const falls = values.length > 1 && last < first;
  const share = formatMeasure(rule.rule, last).endsWith("%") && last <= 1;
  // The far end: as far past the worst level as it lies past the one before it.
  const far = falls
    ? first + (first - (values[1] ?? 0))
    : share
      ? Math.min(1, last + (last - before))
      : last + (last - before);
  const edges = falls ? [far, ...values, 0] : [0, ...values, far];
  const at = (index: number) => edges[index] ?? 0;
  const whole = Math.abs(at(edges.length - 1) - at(0)) || 1;
  const shareOf = (index: number) => Math.round((Math.abs(at(index + 1) - at(index)) / whole) * 1000) / 10;

  return [
    { level: "fine", threshold: null, share: shareOf(0) },
    ...levels.map((step, index) => ({
      level: step.level,
      threshold: formatThreshold(rule.rule, step.value),
      share: shareOf(index + 1),
    })),
  ];
}

/**
 * The built-in rules as cards under the list (VEY-219), the busiest first: each says how many alerts its rule raised in
 * the period and draws its levels as a scale from fine to critical, with the value where each starts. A card opens the
 * rule's page. A rule that is off says so instead.
 */
function Rules({ summary }: { summary: AlertSummary }) {
  // What is open now first, the worst of it first; then the busiest; the quiet last (VEY-235).
  const shown = summary.rules
    .filter((rule) => rule.count > 0 || rule.enabled)
    .sort(
      (one, other) =>
        (other.openCritical ?? 0) - (one.openCritical ?? 0) ||
        (other.open ?? 0) - (one.open ?? 0) ||
        other.count - one.count,
    );

  return (
    <section className="cn-card cn-rules advanced-only" aria-labelledby="cn-alert-rules" data-assistant-part="rules">
      <header>
        <h2 id="cn-alert-rules">Built-in rules</h2>
        <HelpTip label="Built-in rules">
          The rules Veyra checks every 30 seconds, the busiest first: how many alerts each raised in the period, and its
          levels from fine to critical with the value where each starts, as this installation sets them. Each part of
          the bar is as wide as the values it spans. A card opens the rule: what its alerts mean and how to fix them.
          Admins change the levels in Settings → Alert rules. A rule with alerts open now comes first, marked in the
          colour of its worst one; a rule that raised none in the period fades.
        </HelpTip>
      </header>
      <ul className="cn-rule-cards">
        {shown.map((rule) => (
          <li key={rule.rule}>
            <RuleCard rule={rule} />
          </li>
        ))}
      </ul>
    </section>
  );
}

/** One built-in rule as a card: its name and count, then its scale of levels, or that it is off. */
function RuleCard({ rule }: { rule: RuleCount }) {
  const name = ruleName(rule.rule);
  const open = rule.open ?? 0;
  const alerts = `${formatCount(rule.count)} ${rule.count === 1 ? "alert" : "alerts"}${open > 0 ? `, ${formatCount(open)} open now` : ""}`;
  // Open now stands out in the colour of its worst level; alerts earlier stay as they are; a rule that raised none fades.
  const state = open > 0 ? "open" : rule.count > 0 ? "past" : "quiet";
  const tone =
    open === 0
      ? undefined
      : (rule.openCritical ?? 0) > 0
        ? "critical"
        : (rule.openWarning ?? 0) > 0
          ? "warning"
          : "advice";
  const steps = stepsOf(rule);
  const levels = steps.filter((step) => step.threshold !== null);
  const says = rule.enabled
    ? `${name}, ${alerts}: ${levels.map((step) => `${step.level} ${step.threshold ?? ""}`).join(", ")}`
    : `${name}, ${alerts}, off`;

  return (
    <Link
      className={rule.enabled ? "cn-rule-card" : "cn-rule-card off"}
      to={rulePath(rule.rule)}
      aria-label={says}
      data-state={state}
      data-tone={tone}
    >
      <span className="cn-rule-head">
        <span className="cn-rule-name" title={ruleMeasures(rule.rule, rule.windowSeconds)}>
          {name}
        </span>
        <span className="cn-rule-count">
          {open > 0 && (
            <span className="cn-rule-open">
              <i aria-hidden="true" />
              {formatCount(open)} open
            </span>
          )}
          <b>{formatCount(rule.count)}</b> {rule.count === 1 ? "alert" : "alerts"}
        </span>
      </span>
      {rule.enabled ? (
        <span className="cn-rule-scale">
          <span
            className="cn-rule-bar"
            aria-hidden="true"
            style={{ gridTemplateColumns: steps.map((step) => `${step.share}fr`).join(" ") }}
          >
            {steps.map((step) => (
              <i key={step.level} className={`step-${step.level.toLowerCase()}`} />
            ))}
          </span>
          {/* The names under the bar keep to their steps, each at least as wide as its words. */}
          <span
            className="cn-rule-steps"
            style={{ gridTemplateColumns: steps.map((step) => `minmax(max-content, ${step.share}fr)`).join(" ") }}
          >
            {steps.map((step) => (
              <span key={step.level} data-level={step.level.toLowerCase()}>
                <small>{step.level === "fine" ? "Fine" : step.level}</small>
                {step.threshold?.replace(/^within /, "")}
              </span>
            ))}
          </span>
        </span>
      ) : (
        <span className="cn-rule-off">Off. Admins switch it on in Settings → Alert rules.</span>
      )}
    </Link>
  );
}
