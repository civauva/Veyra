import { useMemo } from "react";
import { Link, useSearchParams } from "react-router";

import { api } from "../api/client";
import { useAssistantPage } from "../assistant";
import type { AlertListItem, ContainerCard } from "../api/types";
import { alertTitle } from "../alerts/ruleWords";
import { rulePath } from "../alerts/rulePath";
import { useShell } from "../app/shellContext";
import { alertState } from "../things/heroState";
import { ThingHero } from "../things/ThingHero";
import { AreaStrip, keepView, openArea, ThingLine, type AreaChoice } from "../things/ThingParts";
import { ThingAdvice } from "../advice/ThingAdvice";
import { useThingSummary } from "../things/useThingSummary";
import { carryTime } from "../time/carryTime";
import { OwnPageOnly, PageRoot, usePageParams } from "../ui/embedded";
import { ScreenBar } from "../ui/ScreenBar";
import { TimeChart } from "../ui/instruments";
import { useViewMode } from "../ui/ViewToggle";
import { containerAssistant } from "./ContainerScreen.assistant";
import { useContainerAlerts } from "./useContainerAlerts";
import { containerLogsPath, seriesOf } from "./hostLinks";
import { formatAgo, formatAmount, formatCpuPercent, formatSpan } from "./metricFormat";
import { rangeOf, rangeWords, withRange } from "./metricRange";
import { RangePicker } from "./RangePicker";
import { Ring } from "./Ring";
import { PanelName } from "./TileName";
import { useMetricData } from "./useMetricData";
import "./metrics.css";

/** A container's areas (ADR 0058): Now alone, until it has more of its own. */
const containerAreas: AreaChoice[] = [{ id: "now", label: "Now" }];

/**
 * A Docker container's page (ADR 0018, ADR 0058): its row, with its name, the host it runs on, the line saying what
 * needs the person, and its pin; the strip of its areas; and its Now: CPU and memory now, its CPU over the range,
 * restarts and uptime, and its open alerts with what they mean. A container is named with its host, since two hosts
 * may run containers of one name. Its header (VEY-192) shows its image, and Advanced adds its ID.
 */
export function ContainerScreen() {
  const { status } = useShell();
  const { host = "", name = "", area: asked } = usePageParams();
  const area = openArea(containerAreas, asked);
  const [params, setParams] = useSearchParams();
  const range = rangeOf(params);
  const [mode] = useViewMode();
  // The host's read holds its containers. The key and the call are the host page's, Simple or not, so going between
  // the two reads once.
  const simple = mode !== "advanced";
  const { data, notFound, error } = useMetricData(`host-${host}-${range}-${simple ? "simple" : "all"}`, (signal) =>
    api.hostMetrics(host, range, signal, simple),
  );
  const container = data?.containers.find((each) => each.name === name) ?? null;
  const hostAlerts = useContainerAlerts(host);
  const alerts = useMemo(() => hostAlerts.filter((alert) => alert.block.name === name), [hostAlerts, name]);
  const summary = useThingSummary("container", `${host}/${name}`, null, status.snapshot?.counts);
  const base = `/containers/${encodeURIComponent(host)}/${encodeURIComponent(name)}`;
  const pathOf = (id: string) => (id === "now" ? base : `${base}/${id}`);
  const explained = useMemo(
    () => (data ? { name, host, container, alerts } : null),
    [data, name, host, container, alerts],
  );

  useAssistantPage(containerAssistant, explained, `container::${host}/${name}`);

  return (
    <PageRoot className="metrics" data-view={mode}>
      <ScreenBar
        trail={[
          { label: "Containers", to: carryTime("/containers", params) },
          // The open area ends the trail, and the container's name leads back to its Now.
          ...(area.id === "now"
            ? [{ label: name }]
            : [{ label: name, to: keepView(base, params) }, { label: area.label }]),
        ]}
        view
      >
        <RangePicker value={range} onChange={(next) => setParams(withRange(params, next), { replace: true })} />
      </ScreenBar>
      <OwnPageOnly>
        {/* The header every kind wears (VEY-192); the image says which build runs, so Simple shows it too. */}
        <div data-assistant-part="state" className="as-part-frame">
          <ThingHero
            kind="container"
            name={name}
            state={data ? alertState(alerts, name) : null}
            pin={`container::${host}/${name}`}
            line={summary && <ThingLine summary={summary} pathOf={pathOf} />}
            facts={[
              {
                icon: "server",
                text: (
                  <>
                    on <Link to={keepView(`/hosts/${encodeURIComponent(host)}/containers`, params)}>{host}</Link>
                  </>
                ),
              },
              { icon: "globe", text: container?.environment },
              { icon: "tag", text: container?.image },
              { icon: "clock", text: container && `Last point ${formatAgo(container.lastSeen, new Date())}` },
              { icon: "box", text: container?.id, advanced: true },
            ]}
            actions={[
              { label: "Open logs", icon: "logs", to: containerLogsPath(name) },
              { label: `Open ${host}`, icon: "server", to: keepView(`/hosts/${encodeURIComponent(host)}`, params) },
            ]}
          />
        </div>
        <div data-assistant-part="areas" className="as-part-frame">
          <AreaStrip areas={containerAreas} open={area.id} summary={summary} pathOf={pathOf} />
        </div>
      </OwnPageOnly>

      {error && (
        <p className="metrics-error" role="alert">
          {data ? `Could not refresh: ${error}.` : `The container could not be loaded: ${error}`}
        </p>
      )}
      {area.id === "now" && (notFound || (data && !container)) && (
        <p className="metrics-empty">
          {name} sent no metrics from {host} {rangeWords(range, "within")}.
        </p>
      )}
      {area.id === "now" && alerts.length > 0 && <ContainerNeeds alerts={alerts} />}
      {area.id === "now" && container && <ContainerNow container={container} range={range} />}
      {/* What could be better on the container, from the Advice list (ADR 0067). */}
      {area.id === "advice" && <ThingAdvice thing={`container::${host}/${name}`} name={name} />}
    </PageRoot>
  );
}

/** What needs the person: the container's open alerts, the worst first, each leading to what it means. */
function ContainerNeeds({ alerts }: { alerts: AlertListItem[] }) {
  return (
    <section className="metric-panel" aria-labelledby="container-needs" data-assistant-part="needs">
      <div className="metric-panel-head">
        <PanelName id="container-needs" name="What needs you">
          The container&apos;s open alerts, the worst first. Each says what it found; its rule says what it means and
          how to fix it.
        </PanelName>
      </div>
      <ul className="container-needs">
        {alerts.slice(0, 5).map((alert) => (
          <li key={alert.id} className={alert.severity.toLowerCase()}>
            <Link to={`/alerts/${alert.id}`}>{alertTitle(alert.rule, alert.block, alert.value, false)}</Link>
            <Link className="container-needs-rule" to={rulePath(alert.rule, alert.block)}>
              How to fix it
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The container now: CPU and memory as rings, restarts and uptime, and its CPU over the range. */
function ContainerNow({ container, range }: { container: ContainerCard; range: ReturnType<typeof rangeOf> }) {
  const restarts =
    container.restarts === null ? "no restart count" : `${container.restarts} restarts ${rangeWords(range, "in")}`;
  const memory =
    container.memoryBytes !== null && container.memoryLimitBytes !== null
      ? `${formatAmount(container.memoryBytes)} of ${formatAmount(container.memoryLimitBytes)}`
      : "of its limit";

  return (
    <div className="metric-panels">
      <section data-panel className="metric-panel metric-now" aria-labelledby="container-now" data-assistant-part="now">
        <div className="metric-panel-head">
          <PanelName id="container-now" name="Now">
            CPU in use over the last 5 minutes, as a share of one CPU, and memory in use of the container&apos;s limit,
            from the Collector&apos;s docker_stats receiver. A ring turns amber from 75% and red from 90%. Without a
            memory limit of its own, Docker counts the host&apos;s memory as its limit.
          </PanelName>
          <span>
            {restarts} ·{" "}
            {container.uptimeSeconds === null ? "uptime unknown" : `up ${formatSpan(container.uptimeSeconds)}`}
          </span>
        </div>
        <div className="rings">
          <Ring
            share={container.cpuPercent === null ? null : container.cpuPercent / 100}
            label="CPU"
            detail="of one CPU"
          />
          <Ring share={container.memoryRatio} label="Memory" detail={memory} />
        </div>
      </section>
      <section data-panel className="metric-panel" aria-labelledby="container-cpu" data-assistant-part="cpu">
        <div className="metric-panel-head">
          <PanelName id="container-cpu" name="CPU">
            CPU in use over the range, as a share of one CPU: a container busy on two reads 200%. Point at the chart, or
            use the arrow keys, to read a step; a step opens the container&apos;s logs then.
          </PanelName>
        </div>
        <TimeChart
          title={`CPU of ${container.name}`}
          series={[seriesOf(container.cpu, { color: "var(--metric-pink)", name: "CPU", filled: true })]}
          format={(value) => formatCpuPercent(value)}
          tallest={320}
          moment={(moment) => ({
            href: containerLogsPath(container.name, { from: moment.at, to: moment.until }),
            says: "Click to read its logs then",
          })}
        />
      </section>
    </div>
  );
}
