import { useMemo, useRef } from "react";
import { useLocation } from "react-router";

import { useShell } from "../app/shellContext";
import { OwnPageOnly, PageRoot, usePageParams } from "../ui/embedded";
import { useSearchParams } from "react-router";

import { api } from "../api/client";
import type { HostMetrics, MetricRange } from "../api/types";
import { rulePath } from "../alerts/rulePath";
import { ScreenBar } from "../ui/ScreenBar";
import { useViewMode } from "../ui/ViewToggle";
import { HiddenPanels, PanelsToggle, useEmptyPanels } from "../session/EmptyPanels";
import { BlockPage } from "./BlockPage";
import { ContainerPanel } from "./ContainerPanel";
import { ProgramsPanel } from "./ProgramsPanel";
import { HostIssues } from "./HostIssues";
import { hostAreaAt, hostLogsPath, seriesPicked } from "./hostLinks";
import { formatAgo, formatAmount, formatFull, formatRate, formatShare, shareTone } from "./metricFormat";
import { parentCrumbs, rangeOf, rangeWords, withRange } from "./metricRange";
import { RangePicker } from "./RangePicker";
import { Ring } from "./Ring";
import { PanelName } from "./TileName";
import { useOpenAlerts } from "./database/useOpenAlerts";
import { SilentBanner } from "../alerts/SilentBanner";
import { useMetricData } from "./useMetricData";
import "./metrics.css";
import { IgnoredHere } from "../alerts/IgnoredHere";
import { WatchingChecks } from "../uptime/WatchingChecks";
import { DependenciesPanel } from "../topology/DependenciesPanel";
import { RankedBars, TimeChart, type LeadOf, type TimeMoment } from "../ui/instruments";
import { useHashPulse } from "../ui/useHashPulse";
import { AreaStrip, keepView, openArea, ThingLine, type AreaChoice } from "../things/ThingParts";
import { alertState } from "../things/heroState";
import { ThingHero, type HeroFact } from "../things/ThingHero";
import { exploreWith } from "../explore/exploreAddress";
import { termText } from "../logs/queryText";
import { carryTime } from "../time/carryTime";
import { useThingSummary } from "../things/useThingSummary";
import { ThingAdvice } from "../advice/ThingAdvice";
import { useAssistantPage } from "../assistant";
import { hostAssistant } from "./HostScreen.assistant";

/** A host's areas (ADR 0058), in their own order; the strip puts the worst first. */
const hostAreas: AreaChoice[] = [
  { id: "now", label: "Now" },
  { id: "resources", label: "Resources" },
  { id: "programs", label: "Programs", advanced: true },
  { id: "containers", label: "Containers", advanced: true },
  { id: "dependencies", label: "Dependencies", advanced: true },
  { id: "checks", label: "Checks" },
];

/**
 * A host's page (ADR 0058): its row, with its name, state, the line saying what needs the person, and its pin; the
 * strip of its areas; and the open area under it, over the chosen range. A host serves every environment.
 *
 * - **Now**: its rings now, CPU, memory, and the fullest disk; Advanced adds its recent errors from its logs.
 * - **Resources**: Simple shows CPU, memory, and its disks; Advanced adds CPU by state and load, cache, network, and
 *   disk I/O (VEY-37).
 * - **Programs**, Advanced: what runs on it, added up per program (ADR 0040).
 * - **Containers**, Advanced: its Docker containers (ADR 0018); a container's link opens its row.
 * - **Dependencies**, Advanced: what runs on it, who calls that, and what breaks if the host fails (VEY-125).
 * - **Checks**: the uptime checks that watch it, such as its Windows services (VEY-150).
 */
export function HostScreen() {
  const { trailParents, status } = useShell();
  const { host = "", area: asked } = usePageParams();
  const area = openArea(hostAreas, asked);
  const [params, setParams] = useSearchParams();
  const range = rangeOf(params);
  const [mode] = useViewMode();
  // The Simple view asks for the short read, so the server keeps the programs to five (ADR 0058).
  const simple = mode !== "advanced";
  const { data, notFound, error } = useMetricData(`host-${host}-${range}-${simple ? "simple" : "all"}`, (signal) =>
    api.hostMetrics(host, range, signal, simple),
  );
  // Panels with nothing in the range are hidden unless the person shows them all (ADR 0054).
  const { panels } = useEmptyPanels();
  const page = useRef<HTMLElement>(null);
  // Read once for the banner and the rail beside the screen, so the two never disagree (VEY-63).
  const { alerts } = useOpenAlerts("host", host);
  // The strip's states follow the open alerts, which the shell's live snapshot counts.
  const summary = useThingSummary("host", host, null, status.snapshot?.counts);
  const base = `/hosts/${encodeURIComponent(host)}`;
  const pathOf = (id: string) => (id === "now" ? base : `${base}/${id}`);
  const explained = useMemo(() => (data ? { host, metrics: data, alerts } : null), [host, data, alerts]);

  // The Assistant explains Now (ADR 0070); the other areas get their entries later.
  useAssistantPage(area.id === "now" ? hostAssistant : null, explained, `host::${host}`);

  return (
    <PageRoot ref={page} className="metrics" data-view={mode} data-panels={panels}>
      <ScreenBar
        trail={[
          ...parentCrumbs(trailParents?.host, range, "Hosts", "metrics-hosts"),
          // The open area ends the trail, and the host's name leads back to its Now.
          ...(area.id === "now"
            ? [{ label: host }]
            : [{ label: host, to: keepView(base, params) }, { label: area.label }]),
        ]}
        view
      >
        <RangePicker value={range} onChange={(next) => setParams(withRange(params, next), { replace: true })} />
        <PanelsToggle />
      </ScreenBar>
      <BlockPage
        kind="host"
        name={host}
        alerts={alerts}
        area={area.id}
        areaLabel={area.label}
        head={
          <OwnPageOnly>
            <div data-assistant-part="state" className="as-part-frame">
              <ThingHero
                kind="host"
                name={host}
                state={alertState(alerts, host)}
                pin={`host::${host}`}
                line={summary && <ThingLine summary={summary} pathOf={pathOf} />}
                facts={data ? hostFacts(data) : []}
                actions={[
                  {
                    label: "Open logs",
                    icon: "logs",
                    to: carryTime(exploreWith("logs", { q: termText("host", host) }), params),
                  },
                  { label: "Monitoring settings", icon: "settings", to: "/settings?section=Agents", inEdit: true },
                ]}
              />
            </div>
            <div data-assistant-part="areas" className="as-part-frame">
              <AreaStrip areas={hostAreas} open={area.id} summary={summary} pathOf={pathOf} />
            </div>
          </OwnPageOnly>
        }
      >
        {/* While the host sends nothing, its page says since when, and leads to why (VEY-249). */}
        <SilentBanner alerts={alerts} />
        {error && (
          <p className="metrics-error" role="alert">
            {data ? `Could not refresh: ${error}.` : `The host could not be loaded: ${error}`}
          </p>
        )}
        {notFound && (
          <p className="metrics-empty">
            {host} sent no host metrics {rangeWords(range, "within")}.
          </p>
        )}
        {area.id === "now" && data && (
          <HostNow host={data} areaPath={(id, hash = "") => keepView(`${pathOf(id)}${hash}`, params)} />
        )}
        {area.id === "now" && data && <HostIssues host={host} />}
        {area.id === "now" && mode === "advanced" && <IgnoredHere kind="host" name={host} />}
        {area.id === "resources" &&
          data &&
          (mode === "advanced" ? <HostPanels host={data} range={range} /> : <HostBasics host={data} range={range} />)}
        {area.id === "programs" &&
          data &&
          (data.programs ? (
            <div className="metric-panels">
              <ProgramsPanel programs={data.programs} advanced={mode === "advanced"} />
            </div>
          ) : (
            <p className="metrics-empty">
              {host}&apos;s agent sends no programs. The agent&apos;s process scraper sends them.
            </p>
          ))}
        {area.id === "containers" &&
          data &&
          (data.containers.length > 0 ? (
            <div className="metric-panels">
              <ContainerPanel
                host={host}
                containers={data.containers}
                restarting={data.restartingContainers}
                range={range}
              />
            </div>
          ) : (
            <p className="metrics-empty">No containers run on {host}.</p>
          ))}
        {area.id === "dependencies" && <DependenciesPanel id={`host:${host}`} name={host} environment={null} />}
        {/* What could be better on the host, from the Advice list (ADR 0067). */}
        {area.id === "advice" && <ThingAdvice thing={`host::${host}`} name={host} />}
        {/* The uptime checks that watch the host, such as its Windows services and pings (VEY-150). */}
        {area.id === "checks" && <WatchingChecks watches={{ kind: "host", name: host }} environment={null} />}
      </BlockPage>
      <HiddenPanels root={page} />
    </PageRoot>
  );
}

/** The host's facts for its header (VEY-192): its OS, its size, its environment, and its last point. */
function hostFacts(host: HostMetrics): HeroFact[] {
  const { card } = host;
  const size = [
    card.cpus === null ? null : `${card.cpus} CPUs`,
    card.memoryBytes === null ? null : `${formatAmount(card.memoryBytes)} RAM`,
  ]
    .filter(Boolean)
    .join(" · ");

  return [
    { icon: "monitor", text: card.os },
    { icon: "cpu", text: size || null },
    { icon: "globe", text: card.environment },
    { icon: "clock", text: `Last point ${formatAgo(card.lastSeen, new Date())}` },
  ];
}

/** Props for {@link HostNow}. */
interface HostNowProps {
  /** The host's metrics. */
  host: HostMetrics;
  /** The address of one of the host's areas, with the range, and a part of it to scroll to. */
  areaPath: (id: string, hash?: string) => string;
}

/** The rings: CPU, memory, and the fullest disk, now, each opening the area it sums up (ADR 0058). In both views. */
function HostNow({ host, areaPath }: HostNowProps) {
  const { card } = host;
  const fullest = card.fullestDisk;

  return (
    <section data-panel className="metric-panel metric-now" aria-labelledby="host-now" data-assistant-part="now">
      <div className="metric-panel-head">
        <PanelName id="host-now" name="Now">
          CPU in use over the last 5 minutes, and memory and the fullest disk in use now, from the Collector&apos;s
          hostmetrics receiver. A ring turns amber from 75% and red from 90%. Each ring opens its chart over the range.
        </PanelName>
      </div>
      <div className="rings">
        <Ring
          assistant="cpu"
          share={card.cpuRatio}
          label="CPU"
          detail={card.cpus === null ? "" : `of ${card.cpus} cores`}
          to={areaPath("resources")}
          says="Open CPU and memory over the range"
        />
        <Ring
          assistant="memory"
          share={card.memoryRatio}
          label="Memory"
          detail={card.memoryBytes === null ? "" : `of ${formatAmount(card.memoryBytes)}`}
          to={areaPath("resources")}
          says="Open CPU and memory over the range"
        />
        {fullest && (
          <Ring
            assistant="disk"
            share={fullest.ratio}
            label={`Disk ${fullest.mountpoint}`}
            detail={`${formatAmount(fullest.usedBytes)} of ${formatAmount(fullest.totalBytes)}`}
            to={areaPath("resources", "#host-disks")}
            says="Open the disks"
          />
        )}
      </div>
    </section>
  );
}

/** What a view of a host's panels shows. */
interface HostViewProps {
  /** The host's metrics. */
  host: HostMetrics;
  /** The range the screen shows, for the panels' words. */
  range: MetricRange;
}

/** The tallest a host's chart grows on a tall window (ADR 0058, full page). */
const tallest = 320;

/**
 * Where a moment of a host's chart leads: the programs that ran then, for CPU and memory, whose programs say what used
 * them; the host's logs then, for the network and the disks, which no program read explains.
 *
 * @param host - The host.
 * @param to - What the moment opens.
 * @returns The lead of each moment.
 */
function momentLead(host: string, to: "programs" | "logs"): LeadOf<TimeMoment> {
  return (moment) =>
    to === "programs"
      ? { href: hostAreaAt(host, "programs", moment.at, moment.until), says: "Click to see the programs then" }
      : { href: hostLogsPath(host, moment.at, moment.until), says: "Click to read the host's logs then" };
}

/** The Simple view: CPU and memory on one chart, and the disks. */
function HostBasics({ host, range }: HostViewProps) {
  const name = host.card.name;

  return (
    <div className="metric-panels">
      {/* Simple's one chart takes the whole row, as the disks under it do. */}
      <section data-panel className="metric-panel wide" aria-labelledby="host-cpu-memory">
        <div className="metric-panel-head">
          <PanelName id="host-cpu-memory" name="CPU and memory">
            The share of CPU and of memory in use {rangeWords(range, "over")}. Memory in use leaves out the cache, which
            the system gives back when programs need it. A line that stays high needs a look. A moment opens the
            programs that ran then.
          </PanelName>
        </div>
        <TimeChart
          title="CPU and memory"
          marksPanel
          max={1}
          format={formatShare}
          tallest={tallest}
          moment={momentLead(name, "programs")}
          series={[
            ...seriesPicked(host.cpu, [["total", { color: "var(--accent)", name: "CPU", filled: true }]]),
            ...seriesPicked(host.memory, [["used", { color: "var(--ok-fg)", name: "Memory" }]]),
          ]}
        />
      </section>
      <DiskPanel host={host} />
      <p className="metric-more">Load, CPU by state, cache, network, and disk I/O are in the Advanced view.</p>
    </div>
  );
}

/**
 * Every disk with how full it is and when it is full, as ranked bars, fullest first as the server sends them. Each
 * disk opens its rule with what it means and how to fix it: filling when it fills within 30 days, its space otherwise.
 * In both views; a link to `#host-disks`, as from the disk ring, scrolls here.
 */
function DiskPanel({ host }: { host: HostMetrics }) {
  const section = useRef<HTMLElement>(null);
  const filling = host.fillingDisks;
  const name = host.card.name;
  const { hash } = useLocation();

  useHashPulse("host-disks", section, hash === "#host-disks");

  return (
    <section data-panel className="metric-panel wide" id="host-disks" ref={section} aria-labelledby="host-disks-name">
      <div className="metric-panel-head">
        <PanelName id="host-disks-name" name="Disks">
          Every mounted filesystem, the fullest first, with its share in use and size. When it is full is at the pace of
          its last day; steady means it is not filling. A bar turns amber from 75% and red from 90%. A disk opens its
          rule: what it means and how to fix it.
        </PanelName>
        <span>{filling === 0 ? "none filling" : `${filling} filling · at the pace of the last day`}</span>
      </div>
      {host.disks.length === 0 ? (
        <p className="metrics-empty" data-panel-empty>
          The Collector reports no filesystems for this host.
        </p>
      ) : (
        <RankedBars
          title="Disks"
          format={formatShare}
          max={1}
          items={host.disks.map((disk) => {
            const tone = shareTone(disk.ratio);

            return {
              key: disk.mountpoint,
              label: disk.mountpoint,
              detail: `${sizeOf(disk)} · ${formatFull(disk.daysUntilFull)}`,
              badge: disk.daysUntilFull !== null && disk.daysUntilFull <= 30 ? "filling" : undefined,
              value: disk.ratio,
              tone: tone === "bad" ? "critical" : tone === "warn" ? "warning" : "accent",
            };
          })}
          bar={(item) => {
            const disk = host.disks.find((one) => one.mountpoint === item.key);
            const soon = disk?.daysUntilFull !== null && disk?.daysUntilFull !== undefined && disk.daysUntilFull <= 30;

            return {
              href: rulePath(soon ? "disk-filling" : "disk-space", { kind: "host", name, part: item.key }),
              says: "Click to see its rule and how to fix it",
            };
          }}
        />
      )}
    </section>
  );
}

/** The Advanced view: every panel, the disks included. */
function HostPanels({ host, range }: HostViewProps) {
  const { card } = host;
  const name = card.name;

  return (
    <div className="metric-panels">
      <section data-panel className="metric-panel" aria-labelledby="host-cpu">
        <div className="metric-panel-head">
          <PanelName id="host-cpu" name="CPU">
            The share of CPU in use {rangeWords(range, "over")}, and by state: user is programs, system is the kernel,
            iowait is waiting on disks. Load is how many tasks run or wait, averaged over 1, 5, and 15 minutes; above
            the number of CPUs, work queues up. A moment opens the programs that ran then.
          </PanelName>
          <span className="metric-big">{formatShare(card.cpuRatio)}</span>
        </div>
        <TimeChart
          title="CPU in use"
          marksPanel
          max={1}
          format={formatShare}
          tallest={tallest}
          moment={momentLead(name, "programs")}
          series={seriesPicked(host.cpu, [
            ["total", { color: "var(--accent)", filled: true }],
            ["user", { color: "var(--metric-violet)" }],
            ["system", { color: "var(--metric-teal)" }],
            ["wait", { color: "var(--warning-fg)", name: "iowait" }],
          ])}
        />
        <p className="metric-note">
          Load {host.load.map((one) => (one.latest === null ? "—" : formatRate(one.latest))).join(" · ")} (1, 5, 15
          minutes)
        </p>
      </section>

      <section data-panel className="metric-panel" aria-labelledby="host-memory">
        <div className="metric-panel-head">
          <PanelName id="host-memory" name="Memory">
            The share of memory in use {rangeWords(range, "over")}, and the cache and buffers the system keeps of files.
            The cache is given back when programs need it, so only memory in use near the top needs a look. A moment
            opens the programs that ran then.
          </PanelName>
          <span className="metric-big">
            {formatShare(card.memoryRatio)}
            {card.memoryBytes !== null && card.memoryRatio !== null && (
              <small>
                {" "}
                · {formatAmount(card.memoryRatio * card.memoryBytes)} of {formatAmount(card.memoryBytes)}
              </small>
            )}
          </span>
        </div>
        <TimeChart
          title="Memory"
          marksPanel
          max={1}
          format={formatShare}
          tallest={tallest}
          moment={momentLead(name, "programs")}
          series={seriesPicked(host.memory, [
            ["used", { color: "var(--ok-fg)", filled: true }],
            ["cache", { color: "var(--muted)", name: "cache and buffers", dashed: true }],
          ])}
        />
      </section>

      <DiskPanel host={host} />

      <section data-panel className="metric-panel" aria-labelledby="host-network">
        <div className="metric-panel-head">
          <PanelName id="host-network" name="Network">
            Bytes per second received and sent over every network interface, {rangeWords(range, "over")}. A moment opens
            the host&apos;s logs then.
          </PanelName>
        </div>
        <TimeChart
          title="Network"
          marksPanel
          format={(value) => formatAmount(value, true)}
          tallest={tallest}
          moment={momentLead(name, "logs")}
          series={seriesPicked(host.network, [
            ["received", { color: "var(--accent)" }],
            ["sent", { color: "var(--metric-violet)" }],
          ])}
        />
      </section>

      <section data-panel className="metric-panel" aria-labelledby="host-io">
        <div className="metric-panel-head">
          <PanelName id="host-io" name="Disk I/O">
            Bytes per second read from and written to every disk, {rangeWords(range, "over")}. Long high stretches with
            much iowait on the CPU chart mean the disks hold the host back. A moment opens the host&apos;s logs then.
          </PanelName>
        </div>
        <TimeChart
          title="Disk I/O"
          marksPanel
          format={(value) => formatAmount(value, true)}
          tallest={tallest}
          moment={momentLead(name, "logs")}
          series={seriesPicked(host.diskIo, [
            ["read", { color: "var(--accent)" }],
            ["written", { color: "var(--warning-fg)" }],
          ])}
        />
      </section>
    </div>
  );
}

/** How much of a filesystem is used, such as "41 GB of 80 GB". */
function sizeOf(disk: { usedBytes: number; totalBytes: number }): string {
  return `${formatAmount(disk.usedBytes)} of ${formatAmount(disk.totalBytes)}`;
}
