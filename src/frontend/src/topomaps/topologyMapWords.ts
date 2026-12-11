import type {
  TopologyMapBlock,
  TopologyMapBlockKind,
  TopologyMapBlockState,
  TopologyMapLineState,
  TopologyZoneKind,
} from "../api/types";
import type { TopologyIconName } from "../topology/TopologyParts";
import { formatMs, formatRate, formatShare } from "../topology/topologyFormat";

/** A block kind as the page names it. */
export const blockKindWords: Record<TopologyMapBlockKind, string> = {
  service: "Service",
  database: "Database",
  host: "Host",
  outside: "Outside",
  check: "Check",
  network: "Network",
  user: "Users",
  vendor: "Vendor",
  other: "Other",
};

/** A zone kind as the page names it; a plain zone says nothing more than its name. */
export const zoneKindWords: Record<TopologyZoneKind, string> = {
  plain: "plain",
  environment: "environment",
  network: "network zone",
  system: "system",
};

/**
 * The picture of a block kind, from the dependency map's pictures, so the same thing looks the same on both maps.
 *
 * @param kind - The block's kind.
 * @returns The picture's name.
 */
export function iconOfKind(kind: TopologyMapBlockKind): TopologyIconName {
  switch (kind) {
    case "service":
      return "service";
    case "database":
      return "database";
    case "host":
      return "host";
    case "check":
      return "check";
    case "network":
      return "layers";
    case "user":
      return "entry";
    case "outside":
    case "vendor":
      return "globe";
    default:
      return "group";
  }
}

/**
 * A day as the page's faint line says it, such as "2 Dec", in the person's own zone.
 *
 * @param iso - The instant.
 * @returns The day, or an empty text when there is none.
 */
export function dayWords(iso: string | null | undefined): string {
  if (!iso) {
    return "";
  }

  const date = new Date(iso);

  return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

/**
 * A linked block's figures in one line, as its card shows them: calls, errors, and p95, each only when known.
 *
 * @param state - How the block stands.
 * @returns Such as "96/s · 6.2% err · 1.2s", or null when there are none.
 */
export function figuresLine(state: TopologyMapBlockState | undefined): string | null {
  if (!state) {
    return null;
  }

  const parts = [
    state.callsPerSecond === null ? null : formatRate(state.callsPerSecond),
    state.errorRatio === null ? null : `${formatShare(state.errorRatio)} err`,
    state.p95Ms === null ? null : formatMs(state.p95Ms),
  ].filter((part): part is string => part !== null);

  return parts.length > 0 ? parts.join(" · ") : null;
}

/** How a block is drawn, from its state on the map, or from the block itself before it was read. */
export type BlockLook = TopologyMapBlockState["state"];

/**
 * How a block is drawn: its state as read, or for a block added in the draft, drawn only or linked and not yet read.
 *
 * @param block - The block.
 * @param state - How it stands, if read.
 * @returns Its look.
 */
export function lookOf(block: TopologyMapBlock, state: TopologyMapBlockState | undefined): BlockLook {
  if (!block.link) {
    return "drawn";
  }

  return state && state.state !== "drawn" ? state.state : "unseen";
}

/**
 * What a block's card says under its figures, when its state says more than figures: quiet, unseen, or hidden.
 *
 * @param look - Its look.
 * @param state - How it stands.
 * @returns The words, or null.
 */
export function stateNote(look: BlockLook, state: TopologyMapBlockState | undefined): string | null {
  switch (look) {
    case "quiet":
      return state?.lastSeen ? `No telemetry since ${dayWords(state.lastSeen)}` : "No telemetry for 7 days";
    case "unseen":
      return "No telemetry in this range";
    case "hidden":
      return "Outside what your teams see";
    default:
      return null;
  }
}

/** How a line is drawn: seen, seen and failing or slow, linked with none seen, or drawn only. */
export type LineLook = "seen" | "degraded" | "failing" | "none" | "drawn";

/**
 * How a line is drawn, from what was seen on it and whether both its blocks are linked.
 *
 * @param state - What was seen, if read.
 * @param linked - Whether both its blocks are linked to real blocks.
 * @returns Its look.
 */
export function lineLook(state: TopologyMapLineState | undefined, linked: boolean): LineLook {
  if (!linked) {
    return "drawn";
  }

  if (!state?.seen) {
    return "none";
  }

  return state.health === "failing" ? "failing" : state.health === "degraded" ? "degraded" : "seen";
}

/**
 * The words on a line's pill: its errors when failing, else its calls, or why it has none.
 *
 * @param look - Its look.
 * @param state - What was seen.
 * @returns Such as "140/s", "6.2% err", "none seen", or "drawn only".
 */
export function linePill(look: LineLook, state: TopologyMapLineState | undefined): string {
  if (look === "drawn") {
    return "drawn only";
  }

  if (look === "none") {
    return "none seen";
  }

  if ((look === "failing" || look === "degraded") && state?.errorRatio) {
    return `${formatShare(state.errorRatio)} err`;
  }

  return formatRate(state?.callsPerSecond ?? null);
}

/** A block's look in words, for its chip and its card's name for screen readers. */
export const lookWords: Record<BlockLook, string> = {
  ok: "Healthy",
  warning: "Warning",
  critical: "Critical",
  drawn: "Drawn only",
  unseen: "No telemetry",
  quiet: "Quiet 7 days",
  hidden: "Hidden from you",
};
