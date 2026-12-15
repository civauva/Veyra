import { type ReactNode, type RefObject, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router";

import { api } from "../api/client";
import type { HomeAlert, Overview, OverviewTile, OverviewTileId } from "../api/types";
import { useShell } from "../app/shellContext";
import { useAssistantPage } from "../assistant";
import { useMetricData } from "../metrics/useMetricData";
import { shortCount } from "../resources/resourceFormat";
import { DataFlowView } from "../dataflow/DataFlowView";
import { TopologyPreview } from "../topology/TopologyPreview";
import { BusyBox } from "../ui/BusyBox";
import { useZoom } from "../ui/useZoom";
import { ZoomTools } from "../ui/ZoomCanvas";
import { useSimpleOnly } from "../session/useMayView";
import { readsOf, tileNames } from "./boardModel";
import type { ExpandedTile } from "./useExpanded";
import { OverviewPanel } from "./OverviewPanel";
import { overviewAssistant, type OverviewPage } from "./OverviewScreen.assistant";
import {
  ActivityChart,
  CollectorsTable,
  DatabasesTable,
  Figures,
  HostsTable,
  HostTrendsChart,
  IngestionBars,
  NeedsAttention,
  PipelinesTable,
  ServicesTable,
} from "./OverviewTiles";
import { useFitRows } from "./useFitRows";
import { useTileAccess } from "./useTileAccess";
import { usePageHeight } from "./usePageHeight";
import { UptimeTile } from "./UptimeTile";
import { TopologyMapTile } from "./TopologyMapTile";
import { LogGroupsTile } from "./LogGroupsTile";
import { NeedsYouTile } from "./NeedsYouTile";
import { explorePath } from "../explore/exploreAddress";

/** The window outside a shell, as in a component test: the last 24 hours. */
function outsideWindow(): { from: string; to: string } {
  return { from: new Date(Date.now() - 86_400_000).toISOString(), to: new Date().toISOString() };
}

/**
 * The fewest rows each list asks for, what fits a laptop; a list in a taller tile asks for as many as fit (VEY-81).
 * The full lists are a click away.
 */
const least = { services: 8, hosts: 8, databases: 12, pipelines: 8, alerts: 5, things: 8 };

/**
 * The longest the board stays out of sight waiting for its first reads (VEY-171): a slow part then fills in where it
 * stands instead of holding back the rest.
 */
const revealAtMostMs = 3000;

/** The tiles about Veyra's own plumbing, which only the Advanced view shows. */
const advancedOnly = new Set<OverviewTileId>(["ingestion", "hostTrends", "collectors", "topology", "dataFlow"]);

/** Props for {@link OverviewBoard}. */
export interface OverviewBoardProps {
  /** The tiles in board order, each at its size. */
  tiles: OverviewTile[];
  /** The open alerts, as the shell counts them. */
  alerts: HomeAlert[];
  /** What Customize draws on each tile: its name, size menu, moves, and remove; nothing outside Customize. */
  tools?: (tile: OverviewTile, index: number) => ReactNode;
  /** Grows a tile over the whole Overview, for the map and the data flow; the address carries it. */
  onExpand?: (tile: ExpandedTile) => void;
}

/**
 * The Overview board (ADR 0046): tiles on a grid of 12 columns, each at one of the sizes it is made for, in board
 * order. Six columns on a tablet and one on a phone. Rows are at least 220 pixels high and share the screen's height,
 * so the board fills a large screen as it always did; a tile with a height takes that share of the visible page
 * instead (ADR 0050). One read builds the parts of the tiles on the board; the lists
 * of services and infrastructure read their own pages.
 *
 * The board is laid out out of sight until those first reads answer, then shown in one go (VEY-171), so no tile grows
 * and pushes the others while the page opens; the busy box shows meanwhile when it takes longer than a moment.
 * Customize shows its board at once, as its parts have been read.
 *
 * @param props - The tiles, the alerts, and Customize's tools.
 * @returns The board.
 */
export function OverviewBoard({ tiles, alerts, tools, onExpand }: OverviewBoardProps) {
  const { status, time } = useShell();
  const environment = status.environment;
  const reads = readsOf(tiles);
  const key = JSON.stringify({ choice: time?.choice ?? null, environment, reads });
  const windowNow = () => (time ? time.window() : outsideWindow());
  const fit = {
    services: useFitRows("tbody > tr", least.services),
    hosts: useFitRows("tbody > tr", least.hosts),
    databases: useFitRows("tbody > tr", least.databases),
    pipelines: useFitRows("tbody > tr", least.pipelines),
    alerts: useFitRows(".ov-needs > li", least.alerts),
    things: useFitRows("tbody > tr", least.things),
  };
  const rows = {
    databases: fit.databases.rows,
    pipelines: fit.pipelines.rows,
    services: fit.services.rows,
    hosts: fit.hosts.rows,
    things: fit.things.rows,
  };
  const { data, error } = useMetricData(
    `overview-${key}`,
    (signal) => api.overview(windowNow(), environment, signal, rows, reads),
    { choices: JSON.stringify(rows) },
  );
  const first = tiles[0]?.tile;
  const board = useRef<HTMLDivElement>(null);
  // A tile with a height takes that share of the visible page (ADR 0050).
  const heights = tiles.some((placed) => placed.height);

  usePageHeight(board);

  // The Assistant explains the board as it stands (ADR 0070); in Customize the board is being arranged, not read.
  // The tiles by name, so a board drawn again with the same tiles is the same page.
  const onBoard = tiles.map((placed) => placed.tile).join(" ");
  // What the person may have and do, so a tile missing from the board is explained rightly: taken off, or not theirs.
  const may = useTileAccess();
  const allowed = (Object.keys(tileNames) as OverviewTileId[]).filter((tile) => may(tile)).join(" ");
  const mayCustomize = !useSimpleOnly();
  const explained = useMemo<OverviewPage | null>(
    () =>
      data
        ? {
            environment: environment ?? null,
            overview: data,
            alerts,
            tiles: onBoard.split(" ").filter(Boolean) as OverviewTileId[],
            allowed: allowed.split(" ").filter(Boolean) as OverviewTileId[],
            mayCustomize,
          }
        : null,
    [data, environment, alerts, onBoard, allowed, mayCustomize],
  );

  useAssistantPage(tools ? null : overviewAssistant, explained, null);

  // Whether the board has been shown; once shown it stays.
  const [shown, setShown] = useState(tools !== undefined);
  // What needs attention comes from the shell's snapshot; outside a shell, as in a component test, there is none.
  const snapshotRead = status.snapshot !== null || status.error !== null || time === undefined;
  const firstReads =
    (data !== null || error !== null) && tiles.every((placed) => placed.tile !== "needs" || snapshotRead);
  const waiting = !shown;

  if (waiting && firstReads) {
    setShown(true);
  }

  useEffect(() => {
    if (shown) {
      return;
    }

    const timer = window.setTimeout(() => setShown(true), revealAtMostMs);

    return () => window.clearTimeout(timer);
  }, [shown]);

  const tile = (placed: OverviewTile): ReactNode => {
    switch (placed.tile) {
      case "figures":
        return (
          <>
            <Figures overview={data} />
          </>
        );
      case "needs":
        return <NeedsAttention alerts={alerts} shownAtMost={fit.alerts.rows} bodyRef={fit.alerts.box} />;
      case "needsYou":
        return <NeedsYouTile needs={data?.needsYou ?? null} bodyRef={fit.things.box} />;
      case "activity":
        return (
          <OverviewPanel
            title="Request activity"
            to={explorePath("traces")}
            part="activity"
            whole
            help="HTTP requests and server errors (5xx) across every service that sends HTTP metrics, in each step of the time range."
            meta={data?.figures ? `${shortCount(data.figures.requests.count)} requests` : undefined}
            flush
          >
            {data?.activity &&
              (hasAny(data.activity.points, (point) => [point.requests, point.errors]) ? (
                <ActivityChart activity={data.activity} />
              ) : (
                <p className="ov-empty" data-panel-empty>
                  No service sent HTTP requests in this range.
                </p>
              ))}
          </OverviewPanel>
        );
      case "ingestion":
        return (
          <OverviewPanel
            title="Telemetry ingestion"
            to={explorePath("logs")}
            whole
            help="Log records, spans, and metric points that arrived in each step, counted when they were written."
            flush
          >
            {/* Counted per environment, so the server leaves it out for someone who sees only some blocks (ADR 0047);
                the tile keeps its place on the board and says why. */}
            {data?.ingestion ? (
              hasAny(data.ingestion.points, (point) => [point.logs, point.spans, point.points]) ? (
                <IngestionBars ingestion={data.ingestion} />
              ) : (
                <p className="ov-empty" data-panel-empty>
                  Nothing arrived in this range.
                </p>
              )
            ) : (
              data && (
                <p className="ov-empty" data-panel-empty>
                  Counted for whole environments, so it is not shown to teams that see only some blocks.
                </p>
              )
            )}
          </OverviewPanel>
        );
      case "applications":
        return <ServicesTile page={data?.applications ?? null} bodyRef={fit.services.box} />;
      case "infrastructure":
        return (
          <InfrastructureTile page={data?.infrastructure ?? null} meta={data?.figures?.hosts} bodyRef={fit.hosts.box} />
        );
      case "databases":
        return (
          <OverviewPanel
            title="SQL Server databases"
            to="/databases"
            anchor="databases"
            settled={data !== null}
            help="Every database of every server, worst first: a late backup or a database that is not online first."
            meta={data?.databases ? `${data.databases.total} databases` : undefined}
            foot={<Link to="/databases">All database servers →</Link>}
            flush
            bodyRef={fit.databases.box}
          >
            {data?.databases &&
              (data.databases.total > 0 ? (
                <DatabasesTable databases={data.databases} />
              ) : (
                <p className="ov-empty" data-panel-empty>
                  No SQL Server database is monitored here yet.
                </p>
              ))}
          </OverviewPanel>
        );
      case "pipelines":
        return (
          <OverviewPanel
            title="Pipeline executions"
            to="/jobs"
            help="The latest run of each job, failed ones first: SQL Server Agent jobs, and jobs recognised from traces. Open one for its runs and their steps."
            meta={data?.figures ? `${data.figures.jobs.runs} runs` : undefined}
            foot={<Link to="/jobs">All jobs and pipelines →</Link>}
            flush
            bodyRef={fit.pipelines.box}
          >
            {data?.pipelines && <PipelinesTable pipelines={data.pipelines} to={data.to} />}
          </OverviewPanel>
        );
      case "hostTrends":
        return (
          <OverviewPanel
            title="Host resource trends"
            to="/hosts"
            whole
            help="The average CPU and memory across hosts, and the fullest disk of any host, in each step of the time range."
            flush
          >
            {data?.hostTrends &&
              (hasAny(data.hostTrends.points, (point) => [point.cpu, point.memory, point.disk]) ? (
                <HostTrendsChart hostTrends={data.hostTrends} />
              ) : (
                <p className="ov-empty" data-panel-empty>
                  No host reported its CPU, memory, or disks in this range.
                </p>
              ))}
          </OverviewPanel>
        );
      case "collectors":
        return (
          <OverviewPanel
            title="Collector health"
            to="/settings?section=Agents"
            help="The agents that read your systems for Veyra: their state and when they last reported. Only Admins see them."
            meta={data?.collectors ? `${data.collectors.length} agents` : undefined}
            flush
          >
            {data && <CollectorsTable collectors={data.collectors} to={data.to} />}
          </OverviewPanel>
        );
      case "uptime":
        return <UptimeTile reading={key} />;
      case "topology":
        return <MapTile onExpand={() => onExpand?.("topology")} />;
      case "dataFlow":
        return <FlowTile onExpand={() => onExpand?.("dataFlow")} />;
      case "topologyMap":
        return <TopologyMapTile />;
      case "logGroups":
        return placed.query ? <LogGroupsTile query={placed.query} reading={key} /> : null;
    }
  };

  return (
    <>
      {error && (
        <p className="ov-error" role="alert">
          {error}
        </p>
      )}

      <div className="ov-stage">
        {waiting && (
          <div className="ov-board-busy">
            <BusyBox message="Reading the overview…" />
          </div>
        )}
        {/* The figures keep their own height when they lead the board, instead of a row's (ADR 0046). */}
        <div
          ref={board}
          className="ov-board"
          data-waiting={waiting ? "true" : undefined}
          aria-hidden={waiting ? true : undefined}
          data-first={first}
          data-editing={tools ? "true" : undefined}
          data-heights={heights ? "true" : undefined}
        >
          {tiles.map((placed, index) => (
            <div
              key={placed.query ? `${placed.tile} ${placed.query}` : placed.tile}
              className={["ov-tile", advancedOnly.has(placed.tile) ? "advanced-only" : ""].filter(Boolean).join(" ")}
              data-panel
              data-tile={placed.tile}
              data-size={placed.size}
              data-height={placed.height ?? undefined}
            >
              {tile(placed)}
              {tools?.(placed, index)}
            </div>
          ))}
        </div>
      </div>
    </>
  );
}

/**
 * Whether a series has anything to draw: a value above zero in any step. A chart of nothing but gaps and zeros is an
 * empty tile (ADR 0054).
 *
 * @param points - The steps.
 * @param values - The values of a step.
 * @returns True when any step has a value above zero.
 */
function hasAny<TPoint>(points: TPoint[], values: (point: TPoint) => (number | null)[]): boolean {
  return points.some((point) => values(point).some((value) => value !== null && value > 0));
}

/** The button that grows a tile over the whole Overview (ADR 0046). */
function ExpandButton({ name, onExpand }: { name: string; onExpand: () => void }) {
  return (
    <button type="button" className="ov-expand" aria-label={`Expand ${name}`} title="Expand" onClick={onExpand}>
      <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
        <path
          d="M9.5 2.5h4v4M13.5 2.5 9 7M6.5 13.5h-4v-4M2.5 13.5 7 9"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
        />
      </svg>
      Expand
    </button>
  );
}

/**
 * The dependency map's tile: the map fitted to the tile, with its zoom beside Expand in the header, where it covers
 * nothing (VEY-138).
 */
function MapTile({ onExpand }: { onExpand: () => void }) {
  const zoom = useZoom();

  return (
    <OverviewPanel
      title="Dependency map"
      to="/dependencies"
      whole
      help="Every block of the range and who calls whom, from the traces, with each block's health and each call's errors. It opens fitted to the tile, never larger than its own size; zoom it with the buttons, Ctrl and the wheel, or a pinch, and drag it to move it. Its title opens its own page, where a block can be selected, its blast radius read, and a part of the map added to a topology map."
      meta={
        <span className="ov-zoom-meta">
          <ZoomTools zoom={zoom} />
          <ExpandButton name="Dependency map" onExpand={onExpand} />
        </span>
      }
      flush
    >
      <TopologyPreview zoom={zoom} />
    </OverviewPanel>
  );
}

/** The data flow's tile: the figures and the flow fitted to the tile, with its zoom beside Expand (VEY-138). */
function FlowTile({ onExpand }: { onExpand: () => void }) {
  const zoom = useZoom();

  return (
    <OverviewPanel
      title="Data flow"
      to="/?expand=dataFlow"
      whole
      help="How telemetry moves through Veyra itself: from the senders through the receiver's queues into PostgreSQL, with what was refused or lost and the ingest lag. The flow opens fitted to the tile; zoom it with the buttons, Ctrl and the wheel, or a pinch, and drag it to move it. Open it for Veyra's background work too."
      meta={
        <span className="ov-zoom-meta">
          <ZoomTools zoom={zoom} />
          <ExpandButton name="Data flow" onExpand={onExpand} />
        </span>
      }
    >
      <DataFlowView paused={false} compact zoom={zoom} />
    </OverviewPanel>
  );
}

/** Props for {@link ServicesTile}. */
interface ServicesTileProps {
  /** The Services list's first page from the Overview's read; null until it answers. */
  page: Overview["applications"];
  /** The table's body, measured for how many rows fit. */
  bodyRef: RefObject<HTMLDivElement | null>;
}

/** The services, worst first, as many as fit in the tile, from the Overview's one read (VEY-173). */
function ServicesTile({ page, bodyRef }: ServicesTileProps) {
  return (
    <OverviewPanel
      title="Services"
      to="/services"
      settled={page !== null}
      help="Services worst first: critical, warning, silent ones, then the rest, with their requests, p95, and errors."
      meta={page ? `${page.total} services` : undefined}
      foot={<Link to="/services">All services →</Link>}
      flush
      bodyRef={bodyRef}
    >
      {page && page.items.length === 0 ? (
        <p className="ov-empty" data-panel-empty>
          No service sent telemetry in this range.
        </p>
      ) : (
        <ServicesTable rows={page?.items ?? []} />
      )}
    </OverviewPanel>
  );
}

/** Props for {@link InfrastructureTile}. */
interface InfrastructureTileProps {
  /** The Hosts and containers list's first page from the Overview's read; null until it answers. */
  page: Overview["infrastructure"];
  /** The hosts online and known, from the figures, when the board has them. */
  meta?: { online: number; known: number };
  /** The table's body, measured for how many rows fit. */
  bodyRef: RefObject<HTMLDivElement | null>;
}

/** The hosts and containers, worst first, as many as fit in the tile, from the Overview's one read (VEY-173). */
function InfrastructureTile({ page, meta, bodyRef }: InfrastructureTileProps) {
  return (
    <OverviewPanel
      title="Infrastructure"
      to="/hosts"
      settled={page !== null}
      help="Hosts and containers worst first, with CPU, memory, the fullest disk, and what runs on them."
      meta={meta ? `${meta.online} of ${meta.known} online` : page ? `${page.total} hosts and containers` : undefined}
      foot={<Link to="/hosts">All hosts and containers →</Link>}
      flush
      bodyRef={bodyRef}
    >
      {page && page.items.length === 0 ? (
        <p className="ov-empty" data-panel-empty>
          No host or container reported in this range.
        </p>
      ) : (
        <HostsTable rows={page?.items ?? []} />
      )}
    </OverviewPanel>
  );
}
