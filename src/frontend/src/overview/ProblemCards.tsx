import { useState } from "react";
import { Link, useSearchParams } from "react-router";

import { DiskChart } from "../alerts/DiskChart";
import { ErrorRateChart } from "../alerts/ErrorRateChart";
import { IgnoreMenu } from "../alerts/IgnoreMenu";
import { LatencyChart } from "../alerts/LatencyChart";
import { ruleGuidance } from "../alerts/ruleGuidance";
import { alertFixPath, rulePath, ruleSettingsPath } from "../alerts/rulePath";
import { keepUnits } from "../alerts/alertFormat";
import { alertTitle, formatMeasure, ruleName, serverName, spokenName, subjectLabel } from "../alerts/ruleWords";
import { useAlertDetails } from "../alerts/useAlertDetails";
import { api } from "../api/client";
import type { Headline, HeadlineProblem, HomeAlert } from "../api/types";
import { formatAge } from "../home/homeFormat";
import { useMayAcknowledge } from "../incidents/incidentWords";
import { incidentPath } from "../incidents/incidentShape";
import { useIsAdmin } from "../session/useIsAdmin";
import { carryTime } from "../time/carryTime";
import { NavIcon } from "../ui/NavIcon";
import { alertTarget } from "./needsLines";

/** Props for {@link ProblemCards}. */
export interface ProblemCardsProps {
  /** The headline: its problems and the rest. */
  headline: Headline;
  /** Whether the Advanced view shows them: each card then draws its chart instead of its two figures. */
  advanced: boolean;
  /** Reads the headline again, after someone took a problem. */
  onChanged: () => void;
}

/**
 * What needs you (ADR 0081): at most two cards, one per open incident or alert in none, worst first, and the rest in
 * one row. Each card says how long it has lasted and who is on it, shows its evidence, and ends with the next step.
 * Nothing when nothing is open: the hero already says so.
 *
 * @param props - The headline, the view, and how to read it again.
 * @returns The cards and the row, or nothing.
 */
export function ProblemCards({ headline, advanced, onChanged }: ProblemCardsProps) {
  const { problems, rest } = headline;

  if (problems.length === 0) {
    return null;
  }

  return (
    <section className="hl-problems" aria-label="Problems now" data-assistant-part="needs">
      <div className="hl-cards" data-count={problems.length}>
        {problems.map((problem) => (
          <ProblemCard
            key={problem.incidentId ?? problem.alert.id}
            problem={problem}
            advanced={advanced}
            now={new Date(headline.at)}
            onChanged={onChanged}
          />
        ))}
      </div>
      {rest.count > 0 && (
        <p className="hl-rest">
          <b>
            + {rest.count} more {restWord(rest)}
          </b>
          <span>{rest.things.join(" · ")}</span>
          <Link to="/alerts">All alerts</Link>
        </p>
      )}
    </section>
  );
}

/** "critical", "warnings", or "problems" when both. */
function restWord(rest: Headline["rest"]): string {
  if (rest.critical > 0 && rest.warning > 0) {
    return rest.count === 1 ? "problem" : "problems";
  }

  if (rest.critical > 0) {
    return "critical";
  }

  return rest.count === 1 ? "warning" : "warnings";
}

/** What kind of thing an alert is about, as the card's head names it: "Service", "Host", "Container". */
function kindWord(alert: HomeAlert): string {
  return `${alert.kind[0]?.toUpperCase() ?? ""}${alert.kind.slice(1)}`;
}

/** The first sentence of a text, or its first clause before a semicolon, without its stop: a step to read at a glance. */
function firstSentence(text: string): string {
  const end = text.search(/[.;](\s|$)/);

  return (end < 0 ? text : text.slice(0, end)).trim();
}

/** One problem: its level, thing, and age; the problem and what it means; the evidence; the next step. */
function ProblemCard({
  problem,
  advanced,
  now,
  onChanged,
}: {
  problem: HeadlineProblem;
  advanced: boolean;
  now: Date;
  onChanged: () => void;
}) {
  const [params] = useSearchParams();
  const { alert } = problem;
  const subject = { kind: alert.kind, name: alert.name, part: alert.part };
  const critical = alert.severity === "Critical";
  const guidance = ruleGuidance({ rule: alert.rule, block: { ...subject, id: alert.block } });
  const step = guidance?.steps[0] ? firstSentence(guidance.steps[0].text) : null;
  const meaning = guidance ? firstSentence(guidance.meaning) : null;
  const titleId = `hl-card-${alert.id}`;

  return (
    <article className="hl-card" data-tone={critical ? "bad" : "warn"} aria-labelledby={titleId}>
      <header className="hl-card-head">
        <span className="hl-level">{critical ? "Critical" : "Warning"}</span>
        <Link className="hl-card-where" to={carryTime(alertTarget(alert), params)}>
          {alert.kind === "database"
            ? serverName(alert.name)
            : `${kindWord(alert)} · ${spokenName(alert.kind, alert.name, alert.part)}`}
        </Link>
        <span className="hl-for">for {keepUnits(formatAge(alert.since, now))}</span>
      </header>
      <h2 id={titleId} className="hl-card-title">
        <Link to={`/alerts/${encodeURIComponent(alert.id)}`}>
          {keepUnits(alertTitle(alert.rule, subject, alert.value, false))}
        </Link>
      </h2>
      {meaning && <p className="hl-means">{meaning}.</p>}
      {advanced ? <Evidence alert={alert} /> : <Figures alert={alert} />}
      {problem.others.length > 0 && (
        <p className="hl-others">
          <span>Also in {problem.incidentKey ?? "this incident"}</span>
          {problem.others.slice(0, 4).map((name) => (
            <Link
              key={name}
              className="hl-chip"
              to={problem.incidentId ? carryTime(incidentPath(problem.incidentId), params) : "/alerts"}
            >
              {name}
            </Link>
          ))}
          {problem.others.length > 4 && <span>+ {problem.others.length - 4}</span>}
        </p>
      )}
      <footer className="hl-next">
        <span className="hl-next-label">Next step</span>
        <Link className="hl-step" to={alertFixPath(alert.id)}>
          <span className="hl-step-mark" aria-hidden="true" />
          {step ?? "What it means and how to fix it"}
        </Link>
        <span className="hl-tools">
          <Owner problem={problem} onChanged={onChanged} />
          <RuleLink alert={alert} />
          <IgnoreMenu line={{ rule: alert.rule, kind: alert.kind, name: alert.name, part: alert.part }} />
        </span>
      </footer>
    </article>
  );
}

/** Two figures for Simple: the measure now, and the level it crossed, so how far over it is reads at a glance. */
function Figures({ alert }: { alert: HomeAlert }) {
  return (
    <dl className="hl-figures">
      <div>
        <dt>{ruleName(alert.rule).toLowerCase()}</dt>
        <dd>{keepUnits(formatMeasure(alert.rule, alert.value))}</dd>
      </div>
      <div>
        <dt>{alert.severity === "Critical" ? "critical at" : "warning at"}</dt>
        <dd>{keepUnits(formatMeasure(alert.rule, alert.threshold))}</dd>
      </div>
    </dl>
  );
}

/**
 * The evidence for Advanced: the chart the alert was raised on, with its thresholds, read as its own page reads it;
 * the two figures for a rule without a chart, and while the chart is read.
 */
function Evidence({ alert }: { alert: HomeAlert }) {
  const { alert: details } = useAlertDetails(alert.id);
  const subject = `${subjectLabel({ kind: alert.kind, name: alert.name, part: alert.part })}`;

  if (details?.disk) {
    return (
      <div className="hl-chart" aria-label={`Used space and forecast of ${subject}`}>
        <DiskChart alert={details} disk={details.disk} compact />
      </div>
    );
  }

  if (details?.latency) {
    return (
      <div className="hl-chart" aria-label={`Request duration of ${subject}`}>
        <LatencyChart alert={details} latency={details.latency} compact />
      </div>
    );
  }

  if (details?.series && alert.rule === "error-rate") {
    return (
      <div className="hl-chart" aria-label={`Error rate of ${subject}`}>
        <ErrorRateChart alert={{ ...details, series: details.series }} compact />
      </div>
    );
  }

  return <Figures alert={alert} />;
}

/** Who is on it, and Take it for an Editor while nobody is: the incident's acknowledge (ADR 0026). */
/**
 * The rule that raised the alert, beside it (VEY-235): for Admins, Settings opened at just that rule, where its levels
 * change; for everyone else, the rule's page, which says what it watches and when it warns.
 */
function RuleLink({ alert }: { alert: HomeAlert }) {
  const admin = useIsAdmin();
  const name = ruleName(alert.rule);

  return admin ? (
    <Link
      className="hl-rule"
      to={ruleSettingsPath(alert.rule)}
      aria-label={`Rule settings: ${name}`}
      title={`Change when ${name.toLowerCase()} warns and when it is critical`}
    >
      <NavIcon name="settings" size={15} />
      Rule
    </Link>
  ) : (
    <Link
      className="hl-rule"
      to={rulePath(alert.rule)}
      aria-label={`The rule: ${name}`}
      title={`What ${name.toLowerCase()} watches and when it warns`}
    >
      <NavIcon name="settings" size={15} />
      Rule
    </Link>
  );
}

function Owner({ problem, onChanged }: { problem: HeadlineProblem; onChanged: () => void }) {
  const mayAcknowledge = useMayAcknowledge();
  const [taking, setTaking] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);

  if (problem.acknowledgedBy) {
    const since = problem.acknowledgedAt
      ? new Date(problem.acknowledgedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
      : null;

    return (
      <span className="hl-owner taken">
        <span className="hl-avatar" aria-hidden="true">
          {problem.acknowledgedBy[0]?.toUpperCase()}
        </span>
        {problem.acknowledgedBy} is on it{since ? ` · ${since}` : ""}
      </span>
    );
  }

  const take = () => {
    if (!problem.incidentId) {
      return;
    }

    setTaking(true);
    setFailed(null);
    api
      .acknowledgeIncident(problem.incidentId)
      .then(onChanged)
      .catch((reason: unknown) => setFailed(reason instanceof Error ? reason.message : String(reason)))
      .finally(() => setTaking(false));
  };

  return (
    <span className="hl-owner">
      <span className="hl-nobody">Nobody on it</span>
      {problem.incidentId && mayAcknowledge && (
        <button type="button" className="hl-take" onClick={take} disabled={taking} title="Say you are on it">
          {taking ? "Taking…" : "Take it"}
        </button>
      )}
      {failed && (
        <span className="hl-failed" role="alert">
          {failed}
        </span>
      )}
    </span>
  );
}
