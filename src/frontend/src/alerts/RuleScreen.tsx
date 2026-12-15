import { useEffect, useMemo, useRef, useState } from "react";
import { Link, Navigate, useParams, useSearchParams } from "react-router";

import { api } from "../api/client";
import type { AlertListItem, AlertRule, AlertSummary, BlockKind } from "../api/types";
import { useShell } from "../app/shellContext";
import { useAssistantPage } from "../assistant";
import { isAdmin } from "../session/access";
import { useSession } from "../session/useSession";
import { FixSteps } from "../ui/FixSteps";
import { HelpTip } from "../ui/HelpTip";
import { ScreenBar } from "../ui/ScreenBar";
import { useHashPulse } from "../ui/useHashPulse";
import { useViewMode } from "../ui/ViewToggle";
import { carryTime } from "../time/carryTime";
import { severityWord } from "../home/homeFormat";
import { thingOf } from "./alertLeads";
import { levelMeaning, levelThresholds, levelTone } from "./alertLevels";
import { IgnoredRows } from "./IgnoredRows";
import { ruleGuidance } from "./ruleGuidance";
import { alertFixPath, rulePath, ruleSettingsPath } from "./rulePath";
import { formatThreshold, ruleMeasures, ruleName, ruleOrder, subjectLabel, titleOnScreen } from "./ruleWords";
import { useIgnores } from "./useIgnores";
import { ruleAssistant } from "./RuleScreen.assistant";
import "./rule.css";

/** The block kinds an address may name. */
const kinds: BlockKind[] = ["service", "host", "database", "container"];

/**
 * A rule and how to fix what it finds (VEY-83): the page a warning leads to when it has no alert of its own to open,
 * such as a late backup in a list. It says what the rule measures and where its thresholds stand, what a finding
 * means and the steps to fix it, named for the subject the address gives, and the subject's open alerts of the rule,
 * each a click from its own page; the subject opens its own page and the count lists the rule's alerts. The address
 * may point at `#fix`, which scrolls to the steps and pulses them. What people ignored of the rule is listed under
 * them, with Stop ignoring (ADR 0031); that is configuration, so only Advanced shows it (VEY-242).
 */
export function RuleScreen() {
  const { rule: named = "" } = useParams();
  const [params] = useSearchParams();
  const { status } = useShell();
  const rule = (ruleOrder as string[]).includes(named) ? (named as AlertRule) : null;
  const kind = kinds.find((one) => one === params.get("kind")) ?? null;
  const name = params.get("name");
  const part = params.get("part");
  const subject = kind && name ? { kind, name, part, id: "" } : null;
  const [summary, setSummary] = useState<AlertSummary | null>(null);
  const [open, setOpen] = useState<AlertListItem[] | null>(null);
  const fix = useRef<HTMLElement>(null);
  const [mode] = useViewMode();

  useEffect(() => {
    if (!rule) {
      return undefined;
    }

    const controller = new AbortController();

    api
      .alertSummary(30, status.environment, controller.signal)
      .then(setSummary)
      .catch(() => undefined);
    api
      .alerts(
        {
          days: 30,
          state: "open",
          rules: [rule],
          text: "",
          environment: status.environment,
          ...(subject ? { kind: subject.kind, block: subject.name } : {}),
          ...(subject?.part ? { part: subject.part } : {}),
          order: "worst",
          limit: 20,
        },
        null,
        controller.signal,
      )
      .then((page) => setOpen(page.items))
      .catch(() => setOpen([]));

    return () => controller.abort();
    // The subject's words make the request; the object is new on each render.
  }, [rule, status.environment, subject?.kind, subject?.name, subject?.part]); // eslint-disable-line react-hooks/exhaustive-deps

  const guidance = rule
    ? ruleGuidance({ rule, block: subject ?? { kind: "service", name: "it", part: null, id: "" } })
    : null;
  useHashPulse("fix", fix, guidance !== null);
  // One object while the rule and its open alerts stay the same, so the Assistant is not told of every render.
  const page = useMemo(() => (rule && open ? { rule, open } : null), [rule, open]);
  useAssistantPage(ruleAssistant, page, null);

  // A rule on a log query is its own page (ADR 0060); an older link to it here goes there.
  if (!rule && /^log:[0-9a-f-]{36}$/.test(named)) {
    return <Navigate replace to={rulePath(named as AlertRule)} />;
  }

  if (!rule) {
    return (
      <main className="ru">
        <ScreenBar trail={[{ label: "Alerts", to: "/alerts" }, { label: "Rule" }]} />
        <p className="ru-empty">Veyra has no rule by that name.</p>
      </main>
    );
  }

  const thresholds = summary?.rules.find((one) => one.rule === rule) ?? null;

  return (
    <main className="ru" data-view={mode}>
      <ScreenBar trail={[{ label: "Alerts", to: "/alerts" }, { label: "Rules" }, { label: ruleName(rule) }]} view />
      <header className="ru-head" data-assistant-part="head">
        <h1>{ruleName(rule)}</h1>
        <p>
          {subject ? (
            <>
              About <Link to={carryTime(thingOf(subject), params)}>{subjectLabel(subject)}</Link>.{" "}
            </>
          ) : null}
          {thresholds ? ruleMeasures(rule, thresholds.windowSeconds) : null}
        </p>
        {thresholds && (
          <dl className="ru-thresholds">
            {levelThresholds(thresholds).map(({ severity, threshold }) => (
              <div key={severity}>
                <dt>
                  {severity} at
                  <HelpTip label={`${severity} at`}>{levelMeaning(severity)}</HelpTip>
                </dt>
                <dd className={`ru-${severityWord(severity)}`}>
                  {thresholds.enabled ? formatThreshold(rule, threshold) : "off"}
                </dd>
              </div>
            ))}
            <div>
              <dt>Alerts in 30 days</dt>
              <dd>
                {/* The count is of 30 days, so the list it opens covers the same 30 days. */}
                <Link to={`/alerts?rule=${encodeURIComponent(rule)}&range=30d`}>{thresholds.count}</Link>
              </dd>
            </div>
          </dl>
        )}
      </header>

      {guidance ? (
        <div className="ru-guide" data-assistant-part="fix">
          <section className="ru-card" aria-labelledby="ru-means">
            <h2 id="ru-means">What it means</h2>
            <p>{guidance.meaning}</p>
          </section>
          <section ref={fix} id="fix" className="ru-card" aria-labelledby="ru-fix" tabIndex={-1}>
            <h2 id="ru-fix">
              How to fix
              <HelpTip label="How to fix">
                The steps to take, in order, with scripts ready to copy. Veyra never runs them. Once the measure is back
                under the threshold, an open alert resolves by itself.
              </HelpTip>
            </h2>
            <FixSteps steps={guidance.steps} />
          </section>
        </div>
      ) : (
        <p className="ru-empty">Reading what this rule means…</p>
      )}

      <section className="ru-card" aria-labelledby="ru-open" data-assistant-part="open">
        <h2 id="ru-open">{subject ? `Open alerts of ${subjectLabel(subject)}` : "Open alerts of this rule"}</h2>
        {open === null ? (
          <p className="ru-quiet">Reading the open alerts…</p>
        ) : open.length === 0 ? (
          <p className="ru-quiet">
            None is open now: the measure is under the threshold, or the rule has not checked yet.
          </p>
        ) : (
          <ul className="ru-alerts">
            {open.map((alert) => (
              <li key={alert.id} className={levelTone(alert.severity)}>
                <Link to={alertFixPath(alert.id)}>{titleOnScreen(alert)}</Link>
                <span>{severityWord(alert.severity)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
      {rule && <Ignored rule={rule} />}
      <RulesLink rule={rule} />
    </main>
  );
}

/** What people ignored of the rule (ADR 0031), in Advanced only; nothing while nothing is. */
function Ignored({ rule }: { rule: AlertRule }) {
  const { ignores, stop } = useIgnores({ rule });

  if (!ignores || ignores.length === 0) {
    return null;
  }

  return (
    <section className="ru-card advanced-only" aria-labelledby="ru-ignored" data-assistant-part="ignored">
      <h2 id="ru-ignored">
        Ignored
        <HelpTip label="Ignored">
          Lines and targets someone ignored: the rule opens no alert for them until the ignore ends or is stopped.
          Ignore a line from its bell-off button on the alert.
        </HelpTip>
      </h2>
      <IgnoredRows ignores={ignores} name="target" onStop={(id) => void stop(id)} />
    </section>
  );
}

/** For Admins, where the rule's levels are changed: Settings opened at just this rule (VEY-235). */
function RulesLink({ rule }: { rule: AlertRule }) {
  const { state } = useSession();

  return state.status === "signedIn" && isAdmin(state.session) ? (
    <p className="ru-quiet">
      <Link to={ruleSettingsPath(rule)}>Change when it warns and when it is critical in Settings</Link>
    </p>
  ) : null;
}
