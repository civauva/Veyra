import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";

import { useAssistantPage } from "../../../assistant";
import type { IntegrationDetails, IntegrationModule, Probe } from "../../../api/types";
import { formatBytes } from "../../../home/homeFormat";
import {
  authenticationShort,
  configWords,
  elapsedWords,
  historyWords,
  intervalWords,
  probeFacts,
  probeFailureWords,
  readerWords,
  runTimeWords,
  uptimeWords,
} from "../../../integrations/integrationWords";
import { useIntegration, useModuleCatalog, type IntegrationView } from "../../../integrations/useIntegrations";
import { useServerOverview } from "../../../metrics/database/useServerOverview";
import { seriesOf } from "../../../metrics/hostLinks";
import { formatClockTime } from "../../../metrics/metricFormat";
import { rangeOf, rangeWords } from "../../../metrics/metricRange";
import { MiniLine } from "../../../resources/MiniLine";
import { ReadOnlyNotice } from "../../../session/ReadOnlyNotice";
import { useAdminOnly } from "../../../session/useAdminOnly";
import { sqlServerScript } from "../../../settings/loginScripts";
import { serverStateWords } from "../../../settings/monitoringFormat";
import { carryTime } from "../../../time/carryTime";
import { HelpTip } from "../../../ui/HelpTip";
import { Mark, TimeChart, type TimeMoment } from "../../../ui/instruments";
import { ScreenBar } from "../../../ui/ScreenBar";
import { BlockArt } from "../../../ui/BlockArt";
import { lineOver } from "../database/sqlParts";
import { ConsoleIcon, type ConsoleIconName } from "../ConsoleIcon";
import { integrationAssistant, readIntegration } from "./ConsoleIntegration.assistant";
import { BigState, ModuleRows, PlanValuesSwitch, ScriptBlock } from "./integrationParts";
import { BusyBox } from "../../../ui/BusyBox";
import { useViewMode } from "../../../ui/ViewToggle";
import "./consoleIntegrations.css";

/** The package page's tabs. */
const tabs = [
  { id: "overview", label: "Overview" },
  { id: "configuration", label: "Configuration" },
  { id: "permissions", label: "Permissions" },
  { id: "history", label: "History" },
] as const;

/** One of {@link tabs}. */
type TabId = (typeof tabs)[number]["id"];

/** The engine SQL Server's figures are filed under. */
const engine = "microsoft.sql_server";

/** Each module's picture on the Collected metrics tiles. */
const moduleIcons: Record<string, ConsoleIconName> = {
  core: "metrics",
  activity: "users",
  queries: "search",
  storage: "database",
  backups: "check",
  jobs: "jobs",
  events: "alerts",
  configuration: "settings",
  indexes: "layers",
};

/**
 * The area of Console's SQL Server page that shows what each module reads, so its tile opens it; the server's Now
 * when none does. Index advice is on Queries, with the tuning advice; configuration is on Server.
 */
const moduleAreas: Record<string, string> = {
  activity: "live",
  queries: "queries",
  storage: "storage",
  backups: "backups",
  jobs: "jobs",
  events: "events",
  configuration: "server",
  indexes: "queries",
};

/**
 * Console's package page of a SQL Server integration (VEY-78, reference screenshot 4, ADR 0028): the template and its
 * version, the Collector and its health, configuration validation with Validate now, the metrics each module
 * collected, the checks with the time SQL Server spends on each, the server's key health, the package's facts, Update,
 * Roll back, Remove, and the next steps; then Configuration, Permissions, and History. Only Admins change anything
 * here; anyone else whose teams open Integrations reads it all (ADR 0047).
 *
 * Simple (VEY-242) is short: the name and its state in one sentence, what is broken with how to fix it, the validation
 * with Validate now, and one chart, the server's CPU, which also says whether data arrives. The modules, the tabs, the
 * installation, the Collector, the checks, the package, its actions, and the other charts are Advanced.
 */
export function ConsoleIntegration() {
  const { id = "" } = useParams();
  const view = useIntegration(id);
  const trail = (label: string) => [{ label: "Integrations", to: "/integrations" }, { label }];

  useAssistantPage(integrationAssistant, view.details ?? null, null);

  if (view.notFound) {
    return (
      <main className="cn-screen ig">
        <ScreenBar trail={trail("Not found")} />
        <p className="cn-empty">Veyra monitors no such SQL Server. It may have been removed.</p>
      </main>
    );
  }

  if (!view.details) {
    return (
      <main className="cn-screen ig">
        <ScreenBar trail={trail("…")} />
        {view.error ? (
          <p className="cn-empty">Could not read the integration: {view.error}</p>
        ) : (
          <BusyBox message="Reading the integration…" />
        )}
      </main>
    );
  }

  return <PackagePage view={view} details={view.details} trail={trail(view.details.integration.name)} />;
}

/** Props for {@link PackagePage}. */
interface PackagePageProps {
  view: IntegrationView;
  details: IntegrationDetails;
  trail: { label: string; to?: string }[];
}

/** The page, once the integration is read. */
function PackagePage({ view, details, trail }: PackagePageProps) {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const [removing, setRemoving] = useState(false);
  const { mayChange } = useAdminOnly();
  const { integration, collector } = details;
  const pack = details.package;
  const tab: TabId = tabs.find((one) => one.id === params.get("tab"))?.id ?? "overview";
  const state = serverStateWords(integration.state);
  const [mode] = useViewMode();
  const reading = readIntegration(details);
  const enabled = details.modules.filter((module) => module.enabled);

  function go(next: TabId) {
    setParams(
      (current) => {
        const changed = new URLSearchParams(current);

        if (next === "overview") {
          changed.delete("tab");
        } else {
          changed.set("tab", next);
        }

        return changed;
      },
      { replace: true },
    );
  }

  async function remove() {
    if (await view.remove()) {
      void navigate("/integrations");
    }
  }

  return (
    <main className="cn-screen ig" data-view={mode}>
      <ScreenBar trail={trail} view />
      <div className="cn-head" data-assistant-part="state">
        <BlockArt kind="integration" tone={collector.healthy ? "ok" : "bad"} size="medium" />
        <div className="ig-head-text">
          <h1>
            {pack.name}
            <span className="cn-pill info ig-version">{pack.version}</span>
          </h1>
          <p>
            {integration.name} · read by {readerWords(collector.agentName)} · {integration.environment}
          </p>
          <p className="ig-state-line">
            <b>{reading.verdict.headline}</b> {reading.verdict.text}
          </p>
          <ul className="ig-chips advanced-only" aria-label="Modules on">
            {enabled.map((module) => (
              <li key={module.id}>{module.name.replace(/ and blocking$/, "")}</li>
            ))}
          </ul>
        </div>
        <div className="cn-head-actions">
          <span className={`cn-pill ${state.tone === "wait" ? "info" : state.tone} ig-status`}>
            <i aria-hidden="true" />
            {integration.state === "Receiving" ? `Installed · ${pack.version} active` : state.label}
          </span>
          {mayChange && (
            <button type="button" className="cn-button advanced-only" onClick={() => go("configuration")}>
              <ConsoleIcon name="settings" size={14} />
              Edit
            </button>
          )}
        </div>
      </div>

      {/* The tabs are the configuration, the grants, and the history: Advanced (VEY-242). */}
      <nav className="cn-tabs sq-tabs advanced-only" aria-label="Integration" data-assistant-part="tabs">
        {tabs.map((one) => (
          <button
            key={one.id}
            type="button"
            aria-current={tab === one.id ? "page" : undefined}
            onClick={() => go(one.id)}
          >
            {one.label}
          </button>
        ))}
      </nav>

      <ReadOnlyNotice />
      {(view.error || view.actionError) && (
        <p className="cn-error" role="alert">
          {view.actionError ?? `Could not refresh: ${view.error}`}
        </p>
      )}

      {tab === "overview" && <Overview view={view} details={details} onRemove={() => setRemoving(true)} />}
      {tab === "configuration" && <Configuration view={view} details={details} />}
      {tab === "permissions" && <Permissions details={details} />}
      {tab === "history" && <History details={details} />}

      {mayChange && removing && (
        <RemoveDialog
          name={integration.name}
          busy={view.busy}
          onCancel={() => setRemoving(false)}
          onRemove={() => void remove()}
        />
      )}
    </main>
  );
}

/** Props of the tabs. */
interface TabProps {
  view: IntegrationView;
  details: IntegrationDetails;
}

/** The Overview tab, as reference screenshot 4. */
function Overview({ view, details, onRemove }: TabProps & { onRemove(): void }) {
  const [params] = useSearchParams();
  const range = rangeOf(params);
  const { integration, collector } = details;
  const pack = details.package;
  const config = configWords(collector.configState);
  const probe: Probe | null = view.validation.probe ?? details.validation.lastProbe;
  const lastCheck = probe?.finishedAt ?? null;
  const validationTone = probe?.state === "failed" ? "bad" : config.tone;
  const shownModules = details.modules.filter((module) => module.enabled);
  const behind = pack.version !== pack.latestVersion;
  const { mayChange } = useAdminOnly();

  return (
    <>
      <NeedsYou details={details} probe={probe} />

      <div className="ig-row-three" data-assistant-part="status">
        <section className="cn-card advanced-only" aria-labelledby="ig-installation">
          <header>
            <ConsoleIcon name="check" size={15} />
            <h2 id="ig-installation">Installation</h2>
            <HelpTip label="Installation">
              The template version this server is read with, and when and by whom it was set. A new server takes the
              current version; Update and Roll back move it.
            </HelpTip>
          </header>
          <div className="ig-big-row">
            <BigState
              tone={integration.state === "Receiving" ? "ok" : serverStateWords(integration.state).tone}
              title={integration.state === "Receiving" ? "Installed" : serverStateWords(integration.state).label}
              detail={`Set ${formatClockTime(pack.setAt)}${pack.setBy ? ` by ${pack.setBy}` : ""}`}
            />
            <span className="cn-pill off mono">{pack.version}</span>
          </div>
        </section>
        <section className="cn-card advanced-only" aria-labelledby="ig-collector">
          <header>
            <ConsoleIcon name="metrics" size={15} />
            <h2 id="ig-collector">Collector service</h2>
            <HelpTip label="Collector service">
              The agent&apos;s OpenTelemetry Collector as OpAMP reports it: whether it is healthy, its version, and how
              long it has run since it last started.
            </HelpTip>
          </header>
          <div className="ig-big-row">
            <BigState
              tone={collector.healthy ? "ok" : "bad"}
              title={collector.healthy ? "Healthy" : "Unhealthy"}
              detail={`OpenTelemetry Collector ${pack.collectorVersion ?? "—"} · up ${uptimeWords(collector.uptimeSeconds)}`}
            />
            <span className={collector.healthy ? "cn-pill ok" : "cn-pill bad"}>
              {collector.healthy ? "Running" : "Stopped"}
            </span>
          </div>
        </section>
        <section className="cn-card" aria-labelledby="ig-validation">
          <header>
            <ConsoleIcon name="check" size={15} />
            <h2 id="ig-validation">Configuration validation</h2>
            <HelpTip label="Configuration validation">
              Whether the agent applied the configuration Veyra sent, and the last test of the login and its
              permissions. Validate now runs that test on the agent; its Collector restarts twice for a few seconds.
            </HelpTip>
          </header>
          <div className="ig-big-row">
            {view.validation.running ? (
              <BigState
                tone="wait"
                title="Validating…"
                detail={`${elapsedWords(view.validation.elapsedSeconds)} so far, up to 2 minutes`}
              />
            ) : (
              <BigState
                tone={validationTone}
                title={
                  probe?.state === "failed" && probe.error ? probeFailureWords(probe.error.reason).title : config.title
                }
                detail={
                  collector.configError ??
                  `${collector.configState === "applied" ? "Applied" : config.title} · last check ${lastCheck ? formatClockTime(lastCheck) : "never"}`
                }
              />
            )}
            {mayChange && (
              <button
                type="button"
                className="cn-button ig-validate"
                disabled={view.validation.running}
                onClick={() => view.validate()}
              >
                <ConsoleIcon name="refresh" size={14} />
                Validate now
              </button>
            )}
          </div>
          {/* What a check found shows once it ran here; the last stored one is summed up above. */}
          {view.validation.probe?.result && !view.validation.running && (
            <p className="ig-card-note">{probeFacts(view.validation.probe.result)}</p>
          )}
        </section>
      </div>

      <div className="ig-row-main advanced-only">
        <section className="cn-card" aria-labelledby="ig-collected" data-assistant-part="collected">
          <header>
            <ConsoleIcon name="metrics" size={15} />
            <h2 id="ig-collected">Collected metrics</h2>
            <HelpTip label="Collected metrics">
              The metric series each switched-on module wrote in the time range, and its points over the range. A flat
              or empty line means the module reads nothing: check its permission or the agent. A tile opens the part of
              the server's page that shows what its module reads.
            </HelpTip>
            <span className="cn-meta">{rangeWords(range)}</span>
          </header>
          <div className="ig-tiles">
            {shownModules.map((module) => {
              const facts = `${module.series} ${module.series === 1 ? "metric" : "metrics"} · every ${intervalWords(module.intervalSeconds)}`;
              const area = moduleAreas[module.id];

              return (
                <Mark
                  key={module.id}
                  kind="tile"
                  className="ig-tile"
                  label={`${module.name}: ${facts}`}
                  lead={{
                    href: carryTime(`${serverPathOf(integration.name)}${area ? `/${area}` : ""}`, params),
                    says: "Click to open what it reads on the server",
                  }}
                >
                  <ConsoleIcon name={moduleIcons[module.id] ?? "layers"} size={17} />
                  <div>
                    <b>{module.name}</b>
                    <small>{facts}</small>
                  </div>
                  <MiniLine
                    values={module.line}
                    tone={module.series > 0 ? "ok" : "bad"}
                    className="ig-tile-line"
                    title={`Series points of ${module.name}`}
                  />
                </Mark>
              );
            })}
          </div>
        </section>
        <section className="cn-card" aria-labelledby="ig-checks" data-assistant-part="checks">
          <header>
            <ConsoleIcon name="check" size={15} />
            <h2 id="ig-checks">Active checks</h2>
            <HelpTip label="Active checks">
              The integration&apos;s reads with the time SQL Server spends on each run, from its statement statistics. A
              red dot is a read that fails.
            </HelpTip>
            <span className="cn-meta">time SQL Server spends per run</span>
          </header>
          <dl className="ig-checks">
            {details.checks.map((check) => (
              <div key={check.name}>
                <dt>
                  <i className={check.ok ? "ok" : "bad"} aria-label={check.ok ? "works" : "fails"} />
                  {check.name} <small>{check.module}</small>
                </dt>
                <dd className="mono">{runTimeWords(check.secondsPerRun)}</dd>
              </div>
            ))}
          </dl>
        </section>
      </div>

      <Health name={integration.name} />

      <div className="ig-row-three advanced-only" data-assistant-part="setup">
        <section className="cn-card" aria-labelledby="ig-package">
          <header>
            <ConsoleIcon name="help" size={15} />
            <h2 id="ig-package">Package information</h2>
            <HelpTip label="Package information">
              The template version and the one before it, the Collector versions the template works with, the least SQL
              Server version it supports, and the login with whether it lacks a permission.
            </HelpTip>
          </header>
          <dl className="ig-kv">
            <div>
              <dt>Version</dt>
              <dd>
                {pack.version}
                {pack.previousVersion && pack.previousVersion !== pack.version
                  ? ` (previous ${pack.previousVersion})`
                  : ""}
              </dd>
            </div>
            <div>
              <dt>Collector compatibility</dt>
              <dd>{pack.collectorCompatibility}</dd>
            </div>
            <div>
              <dt>Required SQL Server</dt>
              <dd>{pack.minimumSqlServer}+</dd>
            </div>
            <div>
              <dt>Monitoring login</dt>
              <dd>
                {pack.login}{" "}
                {pack.loginLacks.length === 0 ? (
                  <span className="ig-ok">(least privilege) ✓</span>
                ) : (
                  <span className="cn-bad">lacks {pack.loginLacks.length}</span>
                )}
              </dd>
            </div>
          </dl>
        </section>
        <section className="cn-card" aria-labelledby="ig-actions">
          <header>
            <ConsoleIcon name="settings" size={15} />
            <h2 id="ig-actions">Actions</h2>
            <HelpTip label="Actions">
              Update moves the server to the template Veyra ships now, Roll back to the one before; the agent applies it
              within a minute and the history records it. Remove stops reading the server; what it sent stays until
              retention removes it.
            </HelpTip>
          </header>
          {!mayChange ? (
            <p className="cn-empty">Only Admins update, roll back, or remove an integration.</p>
          ) : (
            <div className="ig-actions">
              <button
                type="button"
                className="cn-button"
                disabled={view.busy || !behind}
                onClick={() => void view.setVersion(pack.latestVersion)}
              >
                {behind ? `Update to ${pack.latestVersion}` : `Update to ${pack.latestVersion} · current`}
              </button>
              {pack.previousVersion && pack.previousVersion !== pack.version && (
                <button
                  type="button"
                  className="cn-button ig-rollback"
                  disabled={view.busy}
                  onClick={() => pack.previousVersion && void view.setVersion(pack.previousVersion)}
                >
                  Roll back to {pack.previousVersion}
                </button>
              )}
              <button type="button" className="cn-button ig-remove" disabled={view.busy} onClick={onRemove}>
                Remove integration
              </button>
            </div>
          )}
        </section>
        <section className="cn-card" aria-labelledby="ig-steps-next">
          <header>
            <ConsoleIcon name="check" size={15} />
            <h2 id="ig-steps-next">Next steps</h2>
            <HelpTip label="Next steps">
              What the installation still lacks: alert thresholds left at their defaults, no notification channel, and
              retention. The server ticks each off once it is done.
            </HelpTip>
          </header>
          <ul className="ig-todo">
            {details.nextSteps.map((step) => (
              <li key={step.id} className={step.done ? "done" : undefined}>
                <span className="ig-tick" aria-hidden="true">
                  {step.done && <ConsoleIcon name="check" size={11} />}
                </span>
                <span className="visually-hidden">{step.done ? "Done: " : "To do: "}</span>
                {step.link && !step.done ? <Link to={step.link}>{step.text}</Link> : <span>{step.text}</span>}
              </li>
            ))}
          </ul>
        </section>
      </div>
    </>
  );
}

/** One thing that keeps the server from being read well, with how to fix it. */
interface Problem {
  /** A key for the list. */
  id: string;
  /** What is wrong, in a few words. */
  title: string;
  /** What to do about it. */
  fix: string;
  /** Where the fix is, when it is a page away. */
  link?: { to: string; label: string };
}

/**
 * What keeps the server from being read well, the worst first: a stopped Collector, a configuration the agent refused,
 * a failed test of the login, failing checks, and permissions the login lacks. A newer template is not a problem.
 *
 * @param details - The integration.
 * @param probe - The newest test of the login, run here or stored.
 * @returns The problems, none when all is well.
 */
function problemsOf(details: IntegrationDetails, probe: Probe | null): Problem[] {
  const { collector } = details;
  const pack = details.package;
  const failing = details.checks.filter((check) => !check.ok);
  const problems: Problem[] = [];

  if (!collector.healthy) {
    problems.push({
      id: "collector",
      title: "The Collector is not running",
      fix: `Nothing is read until it runs again. Start the service or container of ${collector.agentName}.`,
      link: { to: "/settings?section=Agents", label: "Open the agents" },
    });
  }

  if (collector.configState === "failed") {
    problems.push({
      id: "config",
      title: "The agent refused the configuration",
      fix: collector.configError ?? "Validate now tests it again and says why.",
    });
  }

  if (probe?.state === "failed" && probe.error) {
    const words = probeFailureWords(probe.error.reason);

    problems.push({ id: "probe", title: words.title, fix: words.fix });
  }

  if (failing.length > 0) {
    const names = failing.map((check) => check.name).join(", ");

    problems.push({
      id: "checks",
      title: `${failing.length === 1 ? "One check fails" : `${failing.length} checks fail`}: ${names}`,
      fix: "Veyra reads nothing there. The login most often lacks a permission; Validate now tests it again.",
    });
  }

  if (pack.loginLacks.length > 0) {
    problems.push({
      id: "permissions",
      title: `${pack.login} lacks ${pack.loginLacks.join(", ")}`,
      fix: "Run the grants script as an administrator of the server; it changes nothing the login already has.",
      link: { to: "?tab=permissions", label: "Open the grants script" },
    });
  }

  return problems;
}

/** Props for {@link NeedsYou}. */
interface NeedsYouProps {
  /** The integration. */
  details: IntegrationDetails;
  /** The newest test of the login, run here or stored, or null when none ran. */
  probe: Probe | null;
}

/**
 * What needs you on the package page (VEY-242): each problem with how to fix it, in Simple and Advanced alike. Nothing
 * is drawn while the server is read as it should be.
 *
 * @param props - The integration and its newest test of the login.
 * @returns The card, or nothing.
 */
function NeedsYou({ details, probe }: NeedsYouProps) {
  const problems = problemsOf(details, probe);

  if (problems.length === 0) {
    return null;
  }

  return (
    <section className="cn-card ig-needs" aria-labelledby="ig-needs-title" data-assistant-part="needs">
      <header>
        <ConsoleIcon name="alerts" size={15} />
        <h2 id="ig-needs-title">
          {problems.length} {problems.length === 1 ? "needs" : "need"} you
        </h2>
        <HelpTip label="what needs you">
          What keeps Veyra from reading the server well, the worst first, each with how to fix it. A line goes once its
          cause is fixed; Validate now tests the login again at once.
        </HelpTip>
      </header>
      <ul className="ig-needs-list">
        {problems.map((problem) => (
          <li key={problem.id}>
            <b>{problem.title}</b>
            <span>
              {problem.fix}
              {problem.link && (
                <>
                  {" "}
                  <Link className="ig-link" to={problem.link.to}>
                    {problem.link.label} →
                  </Link>
                </>
              )}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * The server's page in Veyra.
 *
 * @param name - The server's name, which is the integration's.
 * @returns Its path.
 */
function serverPathOf(name: string): string {
  return `/databases/${engine}/${encodeURIComponent(name)}`;
}

/**
 * The server's key health over the top bar's range: CPU, waits, and size, from its overview read (ADR 0025). A moment
 * of any of them opens the server's page over that moment.
 */
function Health({ name }: { name: string }) {
  const [params] = useSearchParams();
  const range = rangeOf(params);
  const { data, notFound, error } = useServerOverview(engine, name, range, false);
  const serverPath = serverPathOf(name);
  const moment = (step: TimeMoment) => ({
    href: `${serverPath}?${new URLSearchParams({ from: step.at, to: step.until }).toString()}`,
    says: "Click to open the server then",
  });

  return (
    <section className="cn-card" aria-labelledby="ig-health" data-assistant-part="health">
      <header>
        <ConsoleIcon name="metrics" size={15} />
        <h2 id="ig-health">Key SQL Server health</h2>
        <HelpTip label="Key SQL Server health">
          What the Core and Storage modules read, over the range: SQL Server&apos;s share of the CPU, the time sessions
          spent waiting each second with idle waits left out, and the size of every database together. The server&apos;s
          screen has the rest; a moment of a chart opens it then.
        </HelpTip>
        <Link className="cn-meta ig-meta-link" to={serverPath}>
          Open the server →
        </Link>
      </header>
      {data ? (
        <div className="ig-health">
          <div>
            <TimeChart
              title="CPU"
              format={(value) => `${Math.round(value * 100)}%`}
              max={1}
              height={130}
              series={[
                seriesOf(lineOver("CPU", data.performance.cpu, data.from, data.to, data.performance.starts), {
                  color: "var(--accent)",
                  filled: true,
                }),
              ]}
              moment={moment}
            />
          </div>
          <div className="advanced-only">
            <TimeChart
              title="Waits"
              format={(value) => `${Math.round(value).toLocaleString("en")} ms/s`}
              height={130}
              series={[
                seriesOf(
                  lineOver("Waits", data.performance.waitMsPerSecond, data.from, data.to, data.performance.starts),
                  { color: "var(--warning-fg)" },
                ),
              ]}
              moment={moment}
            />
          </div>
          <div className="advanced-only">
            <TimeChart
              title="Size"
              format={(value) => formatBytes(value)}
              height={130}
              series={[
                seriesOf(lineOver("Size", data.figures.size.line, data.from, data.to), {
                  color: "var(--info-fg)",
                  filled: true,
                }),
              ]}
              moment={moment}
            />
          </div>
        </div>
      ) : (
        <p className="cn-empty">
          {notFound
            ? `${name} has sent nothing yet in the range.`
            : error
              ? `Could not read the server's figures: ${error}`
              : "Reading the server's figures…"}
        </p>
      )}
    </section>
  );
}

/** The Configuration tab: each module's switch and interval, saved together. */
function Configuration({ view, details }: TabProps) {
  const { catalog, error } = useModuleCatalog();
  const stored: IntegrationModule[] = details.modules.map((module) => ({
    id: module.id,
    enabled: module.enabled,
    intervalSeconds: module.intervalSeconds,
  }));
  const [modules, setModules] = useState<IntegrationModule[] | null>(null);
  const [keep, setKeep] = useState<boolean | null>(null);
  const [saved, setSaved] = useState(false);
  const { mayChange } = useAdminOnly();
  const shown = modules ?? stored;
  const pack = details.package;
  const keepShown = keep ?? pack.keepPlanValues;
  const changed =
    (modules !== null && JSON.stringify(modules) !== JSON.stringify(stored)) ||
    (keep !== null && keep !== pack.keepPlanValues);

  async function save() {
    if (await view.saveModules(shown, keepShown)) {
      setModules(null);
      setKeep(null);
      setSaved(true);
    }
  }

  return (
    <div className="ig-row-main">
      <section className="cn-card" aria-labelledby="ig-config-modules">
        <header>
          <ConsoleIcon name="layers" size={15} />
          <h2 id="ig-config-modules">Modules</h2>
          <HelpTip label="Modules">
            Each module&apos;s switch and interval. Saving sends the agent a new configuration; it applies it within a
            minute and the history records the change. Core is always on.
          </HelpTip>
          <span className="cn-meta">each with its own interval</span>
        </header>
        <div className="ig-body">
          {catalog ? (
            <ModuleRows
              catalog={catalog}
              modules={shown}
              disabled={view.busy || !mayChange}
              onChange={(next) => {
                setModules(next);
                setSaved(false);
              }}
            />
          ) : (
            <p className="cn-empty">{error ? `Could not read the modules: ${error}` : "Reading the modules…"}</p>
          )}
          <PlanValuesSwitch
            keep={keepShown}
            queries={shown.find((module) => module.id === "queries")?.enabled ?? true}
            disabled={view.busy || !mayChange}
            onChange={(next) => {
              setKeep(next);
              setSaved(false);
            }}
          />
        </div>
        {mayChange && (
          <footer className="ig-foot">
            <span role="status">{saved ? "Saved. The agent applies it within a minute." : ""}</span>
            <span className="ig-foot-buttons">
              <button
                type="button"
                className="cn-button"
                disabled={!changed || view.busy}
                onClick={() => {
                  setModules(null);
                  setKeep(null);
                }}
              >
                Undo
              </button>
              <button
                type="button"
                className="cn-button primary"
                disabled={!changed || view.busy}
                onClick={() => void save()}
              >
                Save changes
              </button>
            </span>
          </footer>
        )}
      </section>
      <section className="cn-card" aria-labelledby="ig-connection">
        <header>
          <ConsoleIcon name="database" size={15} />
          <h2 id="ig-connection">Connection</h2>
          <HelpTip label="Connection">
            How the agent reaches and signs in to the server. Change the host, the login, or the password on the
            Settings screen&apos;s database monitoring.
          </HelpTip>
        </header>
        <dl className="ig-kv">
          <div>
            <dt>Read by</dt>
            <dd>{details.collector.agentName}</dd>
          </div>
          <div>
            <dt>Environment</dt>
            <dd>{details.integration.environment}</dd>
          </div>
          <div>
            <dt>Authentication</dt>
            <dd>{authenticationShort[pack.authentication]}</dd>
          </div>
          <div>
            <dt>Login</dt>
            <dd>{pack.login}</dd>
          </div>
        </dl>
        <p className="ig-card-note">
          <Link className="ig-link" to="/settings?section=Databases">
            Change the connection in Settings →
          </Link>
        </p>
      </section>
    </div>
  );
}

/** The Permissions tab: what the login lacks, and the grants to run. */
function Permissions({ details }: { details: IntegrationDetails }) {
  const pack = details.package;

  return (
    <section className="cn-card" aria-labelledby="ig-grants">
      <header>
        <ConsoleIcon name="keys" size={15} />
        <h2 id="ig-grants">Permissions</h2>
        <HelpTip label="Permissions">
          The permissions the login {pack.login} lacks, from the permissions read every module runs, and the grants that
          give them. Only an administrator of the server can run the script.
        </HelpTip>
      </header>
      <div className="ig-body">
        {pack.loginLacks.length === 0 ? (
          <p className="ig-found ok">
            <ConsoleIcon name="check" size={14} /> {pack.login} has every permission Veyra reads with, and no more.
          </p>
        ) : (
          <ul className="ig-found bad" aria-label="Missing permissions">
            {pack.loginLacks.map((permission) => (
              <li key={permission}>
                <ConsoleIcon name="close" size={13} /> {permission}
              </li>
            ))}
          </ul>
        )}
        <p className="ig-text">
          {pack.platform === "AzureSqlDatabase"
            ? `Run this in the database ${pack.database ?? ""}, connected as its administrator, to give the user every grant again. It changes nothing for grants it already has.`
            : "Run this in SQL Server Management Studio as an administrator to give the login every grant again. It changes nothing for grants it already has."}
        </p>
        <ScriptBlock
          label="Grants script"
          text={sqlServerScript({
            platform: pack.platform,
            authentication: pack.authentication,
            login: pack.login ?? "",
            password: "",
            database: pack.database ?? undefined,
            part: "grants",
          })}
        />
      </div>
    </section>
  );
}

/** The History tab: version changes and other changes of the integration, newest first. */
function History({ details }: { details: IntegrationDetails }) {
  return (
    <section className="cn-card" aria-labelledby="ig-history">
      <header>
        <ConsoleIcon name="calendar" size={15} />
        <h2 id="ig-history">History</h2>
        <HelpTip label="History">
          The monitoring history of this server: template updates and roll backs with their versions, module changes,
          and when it was added. Kept with the server.
        </HelpTip>
      </header>
      {details.history.length === 0 ? (
        <p className="cn-empty">Nothing has changed since the server was added.</p>
      ) : (
        <div className="cn-table-scroll">
          <table className="cn-table">
            <thead>
              <tr>
                <th scope="col">When</th>
                <th scope="col">What</th>
                <th scope="col" className="wide">
                  Who
                </th>
              </tr>
            </thead>
            <tbody>
              {details.history.map((item, index) => (
                <tr key={`${item.at}-${index}`}>
                  <td className="sq-muted">{formatClockTime(item.at)}</td>
                  <td>
                    {historyWords(item)}
                    <span className="cn-table-sub ig-phone-only">{item.by ?? "Veyra"}</span>
                  </td>
                  <td className="wide">{item.by ?? "Veyra"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/** Props for {@link RemoveDialog}. */
interface RemoveDialogProps {
  name: string;
  busy: boolean;
  onCancel(): void;
  onRemove(): void;
}

/** Asks before removing: Veyra stops reading the server, and its data stays until retention removes it. */
function RemoveDialog({ name, busy, onCancel, onRemove }: RemoveDialogProps) {
  const keep = useRef<HTMLButtonElement>(null);
  const cancel = useRef(onCancel);

  useEffect(() => {
    cancel.current = onCancel;
  }, [onCancel]);

  // Focus goes to Keep once, when the dialog opens: the page refreshing behind it must not pull it back.
  useEffect(() => {
    keep.current?.focus();

    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        cancel.current();
      }
    }

    window.addEventListener("keydown", onKey);

    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className="cn-dialog-scrim" onClick={onCancel}>
      <div
        className="cn-dialog ig-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="ig-remove-title"
        aria-describedby="ig-remove-text"
        onClick={(event) => event.stopPropagation()}
      >
        <h2 id="ig-remove-title">Remove {name}?</h2>
        <p id="ig-remove-text">
          Veyra stops reading this server and sends its agent a configuration without it. What it sent stays until
          retention removes it. Adding it again starts a new history.
        </p>
        <div className="ig-dialog-buttons">
          <button ref={keep} type="button" className="cn-button" onClick={onCancel}>
            Keep it
          </button>
          <button type="button" className="cn-button ig-remove" disabled={busy} onClick={onRemove}>
            Remove {name}
          </button>
        </div>
      </div>
    </div>
  );
}
