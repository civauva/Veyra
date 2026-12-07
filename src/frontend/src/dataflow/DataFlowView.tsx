import type { CSSProperties, ReactNode } from "react";
import { Link, useSearchParams } from "react-router";

import type {
  DataFlow,
  DataFlowQueue,
  DataFlowSender,
  DataFlowStore,
  DataFlowWork,
  FlowSignal,
  FlowState,
  SenderKind,
} from "../api/types";
import { formatClockTime } from "../metrics/metricFormat";
import { carryTime } from "../time/carryTime";
import { formatRate } from "../topology/topologyFormat";
import { HelpTip } from "../ui/HelpTip";
import type { Zoom } from "../ui/useZoom";
import { ZoomCanvas, ZoomTools } from "../ui/ZoomCanvas";
import {
  agoWords,
  flowWidth,
  fullShare,
  lagParts,
  lagState,
  moveSeconds,
  recordNoun,
  recordRate,
  senderCount,
  shortRecords,
  stateWords,
  storeSize,
  workHref,
} from "./dataflowFormat";
import { DataFlowIcon, type DataFlowIconName } from "./DataFlowIcon";
import { useDataFlow } from "./useDataFlow";
import "./dataflow.css";
import { explorePath } from "../explore/exploreAddress";

/** Where the queues' limits are set. */
export const ingestionSettings = "/settings?section=Ingestion";

/**
 * The narrowest the flow is laid out at before it is scaled: above the 980 px at which its stylesheet puts the four
 * columns side by side, with room for their lines.
 */
const flowWidthAtLeast = 1100;

/** The screen that shows each store's telemetry. */
const storeScreens: Record<FlowSignal, string> = {
  logs: explorePath("logs"),
  metrics: explorePath("metrics"),
  traces: explorePath("traces"),
};

/** The picture of each kind of sender. */
const senderIcons: Record<SenderKind, DataFlowIconName> = {
  sdk: "sdk",
  collector: "collector",
  agent: "agent",
  browser: "browser",
};

/** A link that keeps the time range the address holds, as every link from a tile does. */
type Carry = (path: string) => string;

/** Props for {@link DataFlowTools}. */
export interface DataFlowToolsProps {
  /** Whether refreshing is paused. */
  paused: boolean;
  /** Pauses or resumes refreshing. */
  onPausedChange: (paused: boolean) => void;
  /** The flow's zoom, whose buttons lead the tools (VEY-138), or none. */
  zoom?: Zoom;
}

/**
 * The Data flow tab's tools in the Overview's header, as the approved mockup puts them: what the rates mean, Pause,
 * and the way to the ingestion settings.
 *
 * @param props - Whether refreshing is paused, how to change it, and the flow's zoom.
 * @returns The tools.
 */
export function DataFlowTools({ paused, onPausedChange, zoom }: DataFlowToolsProps) {
  const [params] = useSearchParams();

  return (
    <div className="df-tools">
      {zoom && <ZoomTools zoom={zoom} />}
      <span className="df-tools-note">{paused ? "Paused · " : ""}records per second, 10-second average</span>
      <button type="button" className="df-tool" onClick={() => onPausedChange(!paused)}>
        <DataFlowIcon name={paused ? "play" : "pause"} size={14} />
        {paused ? "Resume" : "Pause"}
      </button>
      <Link className="df-tool" to={carryTime(ingestionSettings, params)}>
        Ingestion settings
      </Link>
    </div>
  );
}

/** Props for {@link DataFlowView}. */
export interface DataFlowViewProps {
  /** Whether refreshing is paused: the last picture stays until it resumes. */
  paused: boolean;
  /**
   * Whether it is drawn in a tile of the Overview (ADR 0046): the figures and the flow, without the legend and the
   * background work, which the expanded view shows.
   */
  compact?: boolean;
  /** The flow's zoom, from `useZoom`, when its buttons are elsewhere; without it the canvas keeps its own. */
  zoom?: Zoom;
}

/**
 * How telemetry moves through Veyra itself (VEY-125 part 3), after the approved mockup: the five figures, then the
 * senders, the OTLP receiver with its queues and writers, the PostgreSQL stores, and what reads them, with flow lines
 * whose width follows the records per second, and Veyra's own background work. The figures are live, counted since
 * Veyra started, and read again every 5 seconds until paused. Every part with more behind it links to it, and every
 * warning says what it means and how to fix it.
 *
 * @param props - Whether refreshing is paused, and whether it is drawn in a tile.
 * @returns The figures, the flow, and the work.
 */
export function DataFlowView({ paused, compact = false, zoom }: DataFlowViewProps) {
  const { data, error } = useDataFlow({ live: !paused });
  const [params] = useSearchParams();
  const carry: Carry = (path) => carryTime(path, params);

  if (!data) {
    return error ? (
      <p className="df-message df-bad" role="alert">
        Could not read the data flow: {error}
      </p>
    ) : (
      <p className="df-message" role="status">
        Reading how telemetry flows into Veyra…
      </p>
    );
  }

  return (
    <div className={compact ? "df compact" : "df"}>
      {error && (
        <p className="df-error" role="alert">
          Could not refresh: {error}. The picture below is the last one read.
        </p>
      )}
      <Figures flow={data} carry={carry} label={compact ? "Flow rates" : "Flow figures"} />
      {/*
        The flow is laid out at least as wide as its columns need and scaled to fit its box, which zooms and moves
        (VEY-138); on a phone it is stacked instead, as it reads better unscaled.
      */}
      <ZoomCanvas label="Data flow" contentWidth={flowWidthAtLeast} plainBelow={600} zoom={zoom} className="df-zoom">
        <section className="df-canvas" aria-label={compact ? "How telemetry flows" : "Data flow"}>
          <FlowMap flow={data} carry={carry} live={!paused} />
          {!compact && <Legend flow={data} paused={paused} />}
        </section>
      </ZoomCanvas>
      {!compact && <Work flow={data} carry={carry} />}
    </div>
  );
}

/** Props of one figure tile. */
interface FigureProps {
  /** Its name. */
  label: string;
  /** The figure. */
  value: string;
  /** Its unit, after the figure. */
  unit: string;
  /** The line under it. */
  line: string;
  /** How the figure reads; neutral when left out. */
  tone?: FlowState;
  /** The screen behind it, or null. */
  href?: string | null;
  /** What the figure means, and how to fix it when it is bad. */
  help: ReactNode;
}

/** One of the five figures, with its question mark, and a link when there is something to fix behind it. */
function Figure({ label, value, unit, line, tone, href, help }: FigureProps) {
  return (
    <div className={`df-figure${tone ? ` ${tone}` : ""}`}>
      <p className="df-figure-top">
        {href ? (
          <Link className="df-figure-link" to={href}>
            {label}
          </Link>
        ) : (
          <span>{label}</span>
        )}
        <HelpTip label={label}>{help}</HelpTip>
      </p>
      <p className="df-figure-value">
        <b>{value}</b> <span>{unit}</span>
      </p>
      <p className="df-figure-line">{line}</p>
    </div>
  );
}

/** The five figures across the top: received, stored, refused, lost, and the lag. */
function Figures({ flow, carry, label }: { flow: DataFlow; carry: Carry; label: string }) {
  const figures = flow.figures;
  const lag = lagParts(figures.lagSeconds);
  const lost = figures.lostLastHour;

  return (
    <section className="df-figures" aria-label={label}>
      <Figure
        label="Received"
        value={recordRate(figures.receivedPerSecond)}
        unit="rec/s"
        line={`from ${figures.senders} ${figures.senders === 1 ? "sender" : "senders"}`}
        help="Records Veyra accepted into its queues each second, averaged over the last 10 seconds, and how many senders sent in the last 10 minutes. Counted since Veyra started."
      />
      <Figure
        label="Stored"
        value={recordRate(figures.storedPerSecond)}
        unit="rec/s"
        line={
          figures.averageBatch === null
            ? "nothing written in the last minute"
            : `in batches of ${Math.round(figures.averageBatch)}`
        }
        help="Records the writers stored in PostgreSQL each second, averaged over the last 10 seconds, and their average batch over the last minute. While it stays below Received, the queues fill."
      />
      <Figure
        label="Refused (503)"
        value={String(figures.refusedPerMinute)}
        unit="/min"
        line={figures.refusedReason ?? "nothing refused"}
        tone={figures.refusedPerMinute > 0 ? "caution" : undefined}
        href={figures.refusedPerMinute > 0 ? carry(ingestionSettings) : null}
        help="Requests refused in the last minute because a queue was full, answered with HTTP 503 or gRPC RESOURCE_EXHAUSTED. OpenTelemetry senders retry them, so nothing is lost while their retries last. To stop it, raise the queue's limit in Settings → Ingestion, or give the database more capacity so the writers keep up."
      />
      <Figure
        label="Lost"
        value={shortRecords(lost)}
        unit={`${recordNoun(figures.lostSignal, lost)} · 1 h`}
        line={lost > 0 ? "dropped, queue full" : "nothing dropped"}
        tone={lost > 0 ? "warning" : undefined}
        href={lost > 0 ? carry(ingestionSettings) : null}
        help="Records dropped in the last hour because their queue was full: backpressure, the writers could not keep up. A sender that retried may have delivered them later; one that gave up lost them. Raise the queue's limit in Settings → Ingestion, or give the database more capacity."
      />
      <Figure
        label="Ingest lag"
        value={lag.value}
        unit={lag.unit}
        line="received → searchable"
        tone={lagState(figures.lagSeconds)}
        help="How long a record takes from arriving to being searchable, estimated from the queues' depth and the writers' pace. Under 5 seconds is normal; from 30 seconds the writers are falling behind, so check the database's load and disk."
      />
    </section>
  );
}

/** Props of a flow line. */
interface FlowProps {
  /** Records per second along it, shown on its pill; no pill when left out. */
  rate?: number;
  /** The busiest flow on the screen, which the line's width is measured against. */
  busiest: number;
  /** How it stands: amber for caution, red for a warning; the flow colour otherwise. */
  state?: FlowState;
  /** A plain grey line, as from a store into the query layer. */
  plain?: boolean;
  /** The backpressure pill under it, such as "503 · 42/min", or null. */
  back?: string | null;
  /** What flows along it, for screen readers, such as "OTel SDKs into the receiver". */
  label: string;
  /**
   * Whether the view is live: then a line that carries records moves, light travelling along it the way they go, faster
   * the busier it is. Paused, the picture holds still.
   */
  live?: boolean;
}

/**
 * A flow line with its arrow, its rate's pill, and the backpressure under it when a sender is refused. While live, a
 * line that carries records moves.
 */
function Flow({ rate, busiest, state, plain, back, label, live = false }: FlowProps) {
  const tone = plain ? "plain" : state === "warning" || state === "caution" ? state : rate === 0 ? "still" : "on";
  const width = plain ? 1.5 : rate === undefined ? 2 : flowWidth(rate, busiest);
  const moving = live && !plain && rate !== undefined && rate > 0;
  const style = {
    "--df-w": `${width}px`,
    ...(moving ? { "--df-move": `${moveSeconds(rate, busiest)}s` } : {}),
  } as CSSProperties;

  return (
    <div className={`df-flow ${tone}${moving ? " moving" : ""}`} style={style}>
      <span className="df-flow-line" aria-hidden="true" />
      {rate !== undefined && (
        <span className="df-flow-pill">
          <span className="visually-hidden">{label}: </span>
          {formatRate(rate)}
        </span>
      )}
      {back && (
        <span className="df-flow-back">
          <span className="visually-hidden">refused, sender retries: </span>
          {back}
        </span>
      )}
    </div>
  );
}

/** A state dot, read as its words. */
function Dot({ state }: { state: FlowState }) {
  return <i className={`df-dot ${state}`} role="img" aria-label={stateWords(state)} />;
}

/** The busiest flow on the map, which every line's width is measured against. */
function busiestOf(flow: DataFlow): number {
  return Math.max(
    1,
    ...flow.senders.map((sender) => sender.perSecond),
    ...flow.queues.map((queue) => queue.outPerSecond),
  );
}

/**
 * The map: the four columns on a desktop, laid on one grid so each queue lines up with its store, and one column on
 * tablets and phones, where the sections follow each other with arrows between them. While live, the lines that carry
 * records move and the parts that take them in breathe: the receiver, a queue records enter, and a store being written.
 */
function FlowMap({ flow, carry, live }: { flow: DataFlow; carry: Carry; live: boolean }) {
  const busiest = busiestOf(flow);
  const storesBySignal = new Map(flow.storage.stores.map((store) => [store.signal, store]));
  const maintenance = flow.work.find((work) => work.id === "storage-maintenance");

  return (
    <div className="df-map">
      <section className="df-sec df-sec-senders" aria-label="Senders">
        <h2 className="df-head df-head-senders">Senders · {flow.figures.senders}</h2>
        <ul className="df-senders">
          {flow.senders.map((sender) => (
            <li key={sender.kind} className="df-row df-sender-row">
              <SenderBox sender={sender} carry={carry} />
              <Flow
                rate={sender.perSecond}
                busiest={busiest}
                state={sender.refusedPerMinute > 0 ? sender.state : undefined}
                back={sender.refusedPerMinute > 0 ? `503 · ${sender.refusedPerMinute}/min` : null}
                label={`${sender.label} into the receiver`}
                live={live}
              />
            </li>
          ))}
        </ul>
      </section>

      <Down
        label={`${formatRate(flow.figures.receivedPerSecond)} in`}
        moving={live && flow.figures.receivedPerSecond > 0}
      />

      <section className="df-sec df-sec-ingestion" aria-label="Ingestion">
        <h2 className="df-head df-head-ingestion">Ingestion · OTLP</h2>
        <div className="df-frame df-frame-ingestion" aria-hidden="true" />
        <div className={`df-receiver${live && flow.figures.receivedPerSecond > 0 ? " receiving" : ""}`}>
          <div className="df-receiver-top">
            <span className="df-tile">
              <DataFlowIcon name="receiver" size={18} />
            </span>
            <span className="df-receiver-name">
              <b>OTLP receiver</b>
              <span>{flow.receiver.endpoints ?? "ports not known"}</span>
            </span>
          </div>
          <Keys flow={flow} carry={carry} />
        </div>
        {flow.queues.map((queue, index) => (
          <div key={queue.signal} className={`df-row df-queue-row df-r${index + 1}`}>
            <QueueBox queue={queue} carry={carry} receiving={live && queue.inPerSecond > 0} />
            <Flow
              rate={queue.outPerSecond}
              busiest={busiest}
              state={queue.state}
              label={`${queue.label} into the ${queue.signal} store`}
              live={live}
            />
          </div>
        ))}
        <p className="df-writers">
          <DataFlowIcon name="writers" size={15} />
          {flow.writers.count} {flow.writers.count === 1 ? "writer" : "writers"} · COPY {flow.writers.maxBatch} rows
        </p>
      </section>

      <Down
        label={`${formatRate(flow.figures.storedPerSecond)} stored`}
        moving={live && flow.figures.storedPerSecond > 0}
      />

      <section className="df-sec df-sec-storage" aria-label="Storage">
        <h2 className="df-head df-head-storage">Storage</h2>
        <div className="df-frame df-frame-storage" aria-hidden="true" />
        <div className="df-pg">
          <p className="df-pg-title">
            <DataFlowIcon name="database" size={15} />
            <b>PostgreSQL</b>
            <span>
              {[flow.storage.database, flow.storage.usedBytes === null ? null : storeSize(flow.storage.usedBytes)]
                .filter((part) => part !== null)
                .join(" · ")}
            </span>
          </p>
          <p className="df-pg-note">
            <DataFlowIcon name="clock" size={15} />
            <span>
              Retention runs {maintenance?.schedule ?? "hourly"}
              <br />
              rates computed when read
            </span>
          </p>
        </div>
        {flow.queues.map((queue, index) => {
          const store = storesBySignal.get(queue.signal);

          return store ? (
            <div key={store.signal} className={`df-row df-store-row df-r${index + 1}`}>
              <StoreBox store={store} carry={carry} receiving={live && queue.outPerSecond > 0} />
              <Flow plain busiest={busiest} label={`${store.label} read by the query layer`} />
            </div>
          ) : null;
        })}
      </section>

      <Down label="query" />

      <section className="df-sec df-sec-consumers" aria-label="Screens and alerts">
        <h2 className="df-head df-head-consumers">Screens &amp; alerts</h2>
        <p className="df-query-label" aria-hidden="true">
          Query
        </p>
        <div className="df-query-bar" aria-hidden="true" />
        <Consumers flow={flow} carry={carry} busiest={busiest} />
      </section>
    </div>
  );
}

/**
 * An arrow between two sections when they are stacked, on tablets and phones; a desktop draws the lines instead. It
 * moves, as a flow line does, while records pass along it.
 */
function Down({ label, moving = false }: { label: string; moving?: boolean }) {
  return (
    <div className={`df-down${moving ? " moving" : ""}`} aria-hidden="true">
      <span className="df-down-line" />
      <span className="df-down-pill">{label}</span>
    </div>
  );
}

/** One kind of sender: how many, a few of their names, the signals they send, and its dot. */
function SenderBox({ sender, carry }: { sender: DataFlowSender; carry: Carry }) {
  // Names only while they fit the box, as "2 agents · sql-01, sql-02"; a longer list is a click away.
  const names = sender.count <= 2 ? sender.names.slice(0, 2) : [];
  const troubled = sender.state === "warning" || sender.state === "caution";

  return (
    <div className={`df-box df-sender ${sender.state}${sender.count === 0 ? " idle" : ""}`}>
      <span className="df-tile">
        <DataFlowIcon name={senderIcons[sender.kind]} size={18} />
      </span>
      <div className="df-box-body">
        <p className="df-box-top">
          <Link className="df-box-link" to={carry(sender.href)}>
            {sender.label}
          </Link>
          {troubled && (
            <HelpTip label={sender.label}>
              {sender.refusedPerMinute > 0
                ? `Veyra refused ${sender.refusedPerMinute} of their requests in the last minute because a queue was full (HTTP 503). They retry, so nothing is lost while their retries last. Raise the queue's limit in Settings → Ingestion, or give the database more capacity so the writers keep up.`
                : "Something in what they send needs a look: open them to see which one."}
            </HelpTip>
          )}
          <Dot state={sender.state} />
        </p>
        <p className="df-box-line">
          {senderCount(sender.kind, sender.count)}
          {names.length > 0 && ` · ${names.join(", ")}`}
        </p>
        <p className="df-box-line">
          {sender.signals.length > 0 ? sender.signals.join(" · ") : "nothing in the last 10 minutes"}
        </p>
      </div>
    </div>
  );
}

/** The ingestion keys line of the receiver, amber with a way to the keys when requests were refused for one. */
function Keys({ flow, carry }: { flow: DataFlow; carry: Carry }) {
  const refused = flow.receiver.keysRefusedLastHour;

  return (
    <p className={`df-keys${refused > 0 ? " caution" : ""}`}>
      <DataFlowIcon name="key" size={15} />
      {refused > 0 ? (
        <>
          <Link to={carry("/keys")}>Keys checked · {refused} refused</Link>
          <HelpTip label="Keys refused">
            {`${refused} ${refused === 1 ? "request was" : "requests were"} refused in the last hour for a missing or wrong ingestion key. Check the key the sender uses against Ingestion keys; a revoked key is refused for good.`}
          </HelpTip>
        </>
      ) : (
        <span>Keys checked · 0 refused</span>
      )}
    </p>
  );
}

/** One signal's queue: how full it is, what enters it, and what it dropped; it breathes while records enter it. */
function QueueBox({ queue, carry, receiving }: { queue: DataFlowQueue; carry: Carry; receiving: boolean }) {
  const share = fullShare(queue.ratio);
  const troubled = queue.state === "warning" || queue.state === "caution";

  return (
    <div className={`df-box df-queue ${queue.state}${receiving ? " receiving" : ""}`}>
      <p className="df-box-top">
        <DataFlowIcon name={queue.signal} size={15} />
        <Link className="df-box-link" to={carry(ingestionSettings)}>
          {queue.label}
        </Link>
        {troubled && (
          <HelpTip label={queue.label}>
            {`The ${queue.signal} queue is ${share} full${queue.droppedLastHour > 0 ? ` and dropped ${queue.droppedLastHour} records in the last hour` : ""}. When it is full, Veyra refuses new ${queue.signal} with 503 and senders retry; what they give up on is lost. Raise the queue's limit in Settings → Ingestion, or give the database more capacity so its writer keeps up.`}
          </HelpTip>
        )}
        <b className="df-box-aside">{share}</b>
      </p>
      <span
        className="df-meter"
        role="meter"
        aria-label={`${queue.label} full`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(queue.ratio * 100)}
      >
        <span style={{ width: `${Math.min(100, Math.max(0, queue.ratio * 100))}%` }} />
      </span>
      <p className="df-box-line">
        {shortRecords(queue.queued)} of {shortRecords(queue.capacity)} ·{" "}
        {queue.droppedLastHour > 0 ? (
          <b className="df-bad">{shortRecords(queue.droppedLastHour)} dropped</b>
        ) : (
          `${formatRate(queue.inPerSecond)} in`
        )}
        {(queue.ruleDroppedLastHour ?? 0) > 0 && (
          <>
            {" · "}
            <Link className="df-box-link" to={carry("/settings?section=Logs#log-keeping")}>
              {shortRecords(queue.ruleDroppedLastHour ?? 0)} dropped by rules
            </Link>
          </>
        )}
      </p>
    </div>
  );
}

/** One signal's store: its size, how it is kept, and for how long; it breathes while its queue writes into it. */
function StoreBox({ store, carry, receiving }: { store: DataFlowStore; carry: Carry; receiving: boolean }) {
  return (
    <div className={`df-box df-store${receiving ? " receiving" : ""}`}>
      <p className="df-box-top">
        <DataFlowIcon name={store.signal} size={15} />
        <Link className="df-box-link" to={carry(storeScreens[store.signal])}>
          {store.label}
        </Link>
        <span className="df-box-aside">{storeSize(store.usedBytes)}</span>
      </p>
      <p className="df-box-line">
        {store.detail} · {store.retentionDays} {store.retentionDays === 1 ? "day" : "days"}
      </p>
    </div>
  );
}

/** Props of a consumer's box. */
interface ConsumerProps {
  /** Its picture. */
  icon: DataFlowIconName;
  /** Its name. */
  title: string;
  /** The screen behind it, or null. */
  href: string | null;
  /** The figure beside its name, or null. */
  aside: string | null;
  /** How the figure reads. */
  tone?: FlowState;
  /** The line under its name. */
  line: string;
  /** What a troubled figure means and how to fix it, or null. */
  help?: string | null;
}

/** One of what reads the stored telemetry: the screens, the alert rules, the incidents, or the notifications. */
function ConsumerBox({ icon, title, href, aside, tone, line, help }: ConsumerProps) {
  return (
    <div className="df-box df-consumer">
      <p className="df-box-top">
        <DataFlowIcon name={icon} size={15} />
        {href ? (
          <Link className="df-box-link" to={href}>
            {title}
          </Link>
        ) : (
          <b className="df-box-title">{title}</b>
        )}
        {help && <HelpTip label={title}>{help}</HelpTip>}
        {aside && <b className={`df-box-aside${tone ? ` ${tone}` : ""}`}>{aside}</b>}
      </p>
      <p className="df-box-line">{line}</p>
    </div>
  );
}

/** What reads the stores through the query layer: the screens and the alert rules, then incidents and notifications. */
function Consumers({ flow, carry, busiest }: { flow: DataFlow; carry: Carry; busiest: number }) {
  const consumers = flow.consumers;
  const retrying = consumers.retryingNotifications;
  const pending = consumers.pendingNotifications;

  return (
    <ul className="df-consumers">
      <li className="df-row df-consumer-row">
        <Flow busiest={busiest} label="Query into the screens" />
        <ConsumerBox
          icon="screen"
          title="Screens"
          href={null}
          aside={`${consumers.liveStreams} live`}
          tone="ok"
          line="SSE · Overview, Logs, Traces"
        />
      </li>
      <li className="df-row df-consumer-row">
        <Flow busiest={busiest} label="Query into the alert rules" />
        <ConsumerBox
          icon="bell"
          title="Alert evaluation"
          href={carry("/alerts")}
          aside={`${consumers.openAlerts} open`}
          tone={consumers.openAlerts > 0 ? "caution" : undefined}
          line={`every ${consumers.evaluationSeconds} s · ${consumers.openCriticals} critical`}
        />
      </li>
      <li className="df-step" aria-hidden="true" />
      <li className="df-row df-consumer-row">
        <ConsumerBox
          icon="incident"
          title="Incidents"
          href={carry("/incidents")}
          aside={null}
          line="related alerts grouped"
        />
      </li>
      <li className="df-step" aria-hidden="true" />
      <li className="df-row df-consumer-row">
        <ConsumerBox
          icon="mail"
          title="Notifications"
          href={carry("/notifications")}
          aside={retrying > 0 ? `${retrying} retrying` : pending > 0 ? `${pending} waiting` : null}
          tone={retrying > 0 ? "caution" : undefined}
          line={pending > 0 ? `outbox · ${pending} waiting` : "outbox · nothing waiting"}
          help={
            retrying > 0
              ? `${retrying} ${retrying === 1 ? "notification" : "notifications"} failed to send and will be tried again. Test the channel on the Notifications screen: one that keeps failing has a wrong address, URL, or email server.`
              : null
          }
        />
      </li>
    </ul>
  );
}

/** The legend under the map, and since when the figures are counted. */
function Legend({ flow, paused }: { flow: DataFlow; paused: boolean }) {
  return (
    <ul className="df-legend" aria-label="Legend">
      <li>
        <i className="df-key-flow" aria-hidden="true" />
        flow, width by records/s
      </li>
      <li>
        <i className="df-key-back" aria-hidden="true" />
        backpressure: 503, sender retries
      </li>
      <li>
        <i className="df-key-queue" aria-hidden="true" />
        queue above 80%
      </li>
      <li>
        <b className="df-bad">red</b> figures: loss, shown where it happens
      </li>
      <li className="df-legend-since">
        {paused ? "Paused · counted" : "Live, counted"} since Veyra started,{" "}
        {formatClockTime(flow.since, new Date(flow.at))}
      </li>
    </ul>
  );
}

/** Veyra's own background work: each job, how often it runs, what its last run said, and its dot. */
function Work({ flow, carry }: { flow: DataFlow; carry: Carry }) {
  return (
    <section className="df-work" aria-labelledby="df-work-title">
      <div className="df-work-head">
        <h2 id="df-work-title">Veyra&rsquo;s own work</h2>
        <span>background jobs that keep the flow running</span>
        <HelpTip label="Veyra's own work">
          The jobs inside Veyra that evaluate alerts, send notifications, keep partitions and retention, and look after
          agents. A dot turns amber when a job&rsquo;s last run failed or it is two runs overdue; grey means it has not
          run since Veyra started.
        </HelpTip>
      </div>
      <ul className="df-work-list">
        {flow.work.map((work) => (
          <WorkRow key={work.id} work={work} at={flow.at} carry={carry} />
        ))}
      </ul>
    </section>
  );
}

/** One job of Veyra's own work. */
function WorkRow({ work, at, carry }: { work: DataFlowWork; at: string; carry: Carry }) {
  const href = workHref(work.id);
  const ran = work.lastRunAt ? `ran ${agoWords(work.lastRunAt, at)}` : "not run yet";
  const meta = [work.schedule, work.detail, ran].filter((part) => part !== null).join(" · ");

  return (
    <li className={`df-job ${work.state}`}>
      <DataFlowIcon name="clock" size={15} />
      <span className="df-job-text">
        {href ? (
          <Link className="df-job-name" to={carry(href)}>
            {work.name}
          </Link>
        ) : (
          <b className="df-job-name">{work.name}</b>
        )}
        <span className="df-job-meta">{meta}</span>
      </span>
      {(work.state === "caution" || work.state === "warning") && (
        <HelpTip label={work.name}>
          {`Its last run failed, or it has missed two of its runs${work.detail ? ` (${work.detail})` : ""}. Veyra tries again on the next run; Veyra's own log says why, and a restart starts the job afresh.`}
        </HelpTip>
      )}
      <Dot state={work.state} />
    </li>
  );
}
