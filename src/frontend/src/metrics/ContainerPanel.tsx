import { useEffect } from "react";
import { Link, useLocation } from "react-router";

import type { AlertListItem, ContainerCard, MetricRange } from "../api/types";
import { alertTitle, containerAnchor, containerPath } from "../alerts/ruleWords";
import { BlockArt } from "../ui/BlockArt";
import { DataTable, type TableColumn } from "../ui/instruments";
import { formatAmount, formatCpuPercent, formatShare, formatSpan, shareTone } from "./metricFormat";
import { rangeSearch, rangeWords } from "./metricRange";
import { containerLogsPath } from "./hostLinks";
import { Sparkline } from "./Sparkline";
import { useContainerAlerts } from "./useContainerAlerts";
import { PanelName } from "./TileName";

/** Props for {@link ContainerPanel}. */
interface ContainerPanelProps {
  /** The host the containers run on. */
  host: string;
  /** Its containers, by name. */
  containers: ContainerCard[];
  /** How many restarted within the range, counted on the server (VEY-68). */
  restarting: number;
  /** The range the restarts are counted over. */
  range: MetricRange;
}

/**
 * The Docker containers of a host (ADR 0018): each with its image, CPU now and over the range, memory of its limit as
 * a bar, restarts, uptime, and a way into its logs, on the shared table (ADR 0058): a row opens the container's page,
 * keeping the range. A container with an open alert says so and leads to it; one reached by a link to its row is
 * scrolled to and marked. The columns that matter least go first on narrow screens.
 */
export function ContainerPanel({ host, containers, restarting, range }: ContainerPanelProps) {
  const alerts = useContainerAlerts(host);
  const { hash } = useLocation();
  const picked = hash.length > 1 ? decodeURIComponent(hash.slice(1)) : null;

  useEffect(() => {
    if (!picked) {
      return undefined;
    }

    // Panels above the row may still be loading and push it away, so the row is kept in view while the screen
    // changes, until the person scrolls or clicks themselves, for at most ten seconds on a slow connection. The
    // changes are watched rather than the page's size: the app's frame never grows, its screen scrolls inside it.
    const show = () => document.getElementById(picked)?.scrollIntoView?.({ block: "center" });
    const changing = new MutationObserver(show);
    const stops = ["wheel", "touchmove", "keydown", "pointerdown"];
    const stop = () => {
      changing.disconnect();
      stops.forEach((name) => window.removeEventListener(name, stop));
    };

    show();
    changing.observe(document.body, { childList: true, subtree: true, characterData: true });
    stops.forEach((name) => window.addEventListener(name, stop, { passive: true }));
    const timer = window.setTimeout(stop, 10000);

    return () => {
      window.clearTimeout(timer);
      stop();
    };
  }, [picked]);

  const columns: TableColumn<ContainerCard>[] = [
    {
      key: "name",
      title: "Container",
      sortable: false,
      main: true,
      cell: (container) => (
        <span className="container-name">
          {/* The container's drawing (VEY-88), lit by its worst open alert. */}
          <BlockArt kind="container" tone={toneOf(worstOf(container))} size="small" />
          <span>
            <b>{container.name}</b>
            <small>{[container.image, container.id].filter(Boolean).join(" · ") || "image not reported"}</small>
          </span>
        </span>
      ),
    },
    {
      key: "alert",
      title: "Needs you",
      sortable: false,
      priority: 2,
      cell: (container) => {
        const worst = worstOf(container);

        return worst ? (
          <span data-controls="">
            <Link className={`container-alert ${worst.severity.toLowerCase()}`} to={`/alerts/${worst.id}`}>
              {alertTitle(worst.rule, worst.block, worst.value, false)}
            </Link>
          </span>
        ) : (
          <span className="container-fine">Nothing</span>
        );
      },
    },
    {
      key: "cpu",
      title: "CPU",
      sortable: false,
      cell: (container) => (
        <span className="container-cpu">
          <b>{formatCpuPercent(container.cpuPercent)}</b>
          <Sparkline
            line={container.cpu}
            color="var(--metric-pink)"
            title={`CPU of ${container.name}`}
            format={formatCpuPercent}
          />
        </span>
      ),
    },
    {
      key: "memory",
      title: "Memory of its limit",
      sortable: false,
      cell: (container) => <MemoryCell container={container} />,
    },
    {
      key: "restarts",
      title: "Restarts",
      sortable: false,
      priority: 2,
      cell: (container) =>
        container.restarts === null ? (
          "—"
        ) : (
          <span className="container-restarts">
            <b className={(container.restarts ?? 0) > 0 ? "warn" : undefined}>
              {container.restarts} {rangeWords(range, "in")}
            </b>
            {container.restartsTotal !== null && <small>{container.restartsTotal} in all</small>}
          </span>
        ),
    },
    {
      key: "up",
      title: "Up",
      sortable: false,
      priority: 3,
      cell: (container) => (container.uptimeSeconds === null ? "—" : formatSpan(container.uptimeSeconds)),
    },
    {
      key: "logs",
      title: "Logs",
      sortable: false,
      priority: 2,
      align: "end",
      cell: (container) => (
        <span data-controls="">
          <Link
            className="container-logs-link"
            to={containerLogsPath(container.name)}
            aria-label={`Logs of ${container.name}`}
          >
            Logs
          </Link>
        </span>
      ),
    },
  ];

  /** The worst open alert of a container, which the server sends worst first. */
  function worstOf(container: ContainerCard): AlertListItem | undefined {
    return alerts.find((alert) => alert.block.name === container.name);
  }

  return (
    <section data-panel className="metric-panel wide container-panel" aria-labelledby="host-containers">
      <div className="metric-panel-head">
        <PanelName id="host-containers" name="Containers">
          The Docker containers on this host, from the Collector&apos;s docker_stats receiver: CPU over the last 5
          minutes and over the range, memory of its limit, restarts in the range, and how long it has been up. A bar
          turns amber from 75% and red from 90%. A row opens the container.
        </PanelName>
        <span>
          {containers.length === 1 ? "1 container" : `${containers.length} containers`} ·{" "}
          {restarting === 0 ? "none restarted" : `${restarting} restarted`} {rangeWords(range, "in")}
        </span>
      </div>
      <DataTable
        label="Containers"
        columns={columns}
        rows={containers}
        rowKey={(container) => container.name}
        row={(container) => ({
          href: `${containerPath({ kind: "container", name: container.name, part: host })}?${rangeSearch(range)}`,
          says: "Click to open the container",
        })}
        sort={null}
        selected={containers.find((container) => picked === containerAnchor(container.name))?.name ?? null}
        rowId={(container) => containerAnchor(container.name)}
        rowClass={(container) => worstOf(container)?.severity.toLowerCase()}
      />
      <p className="metric-note">
        CPU is a share of one CPU, so a container busy on two reads 200%. Without a memory limit of its own, Docker
        counts the host&apos;s memory as its limit.
      </p>
    </section>
  );
}

/** The tone of a container's drawing from its worst open alert. */
function toneOf(worst: AlertListItem | undefined): "ok" | "warn" | "bad" {
  // Advice is a recommendation and leaves the drawing calm (ADR 0061).
  return !worst || worst.severity === "Advice" ? "ok" : worst.severity === "Critical" ? "bad" : "warn";
}

/** A container's memory of its limit: a meter and the amounts. */
function MemoryCell({ container }: { container: ContainerCard }) {
  const tone = shareTone(container.memoryRatio);

  return (
    <span className="container-memory">
      <span
        className="disk-bar"
        role="meter"
        aria-label={`${container.name} memory of its limit`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round((container.memoryRatio ?? 0) * 100)}
      >
        <i className={tone} style={{ width: `${Math.min(1, container.memoryRatio ?? 0) * 100}%` }} />
      </span>
      <span className="disk-text">
        <b className={tone === "ok" ? undefined : tone}>{formatShare(container.memoryRatio)}</b>
        {container.memoryBytes !== null && container.memoryLimitBytes !== null && (
          <>
            {" "}
            · {formatAmount(container.memoryBytes)} of {formatAmount(container.memoryLimitBytes)}
          </>
        )}
      </span>
    </span>
  );
}
