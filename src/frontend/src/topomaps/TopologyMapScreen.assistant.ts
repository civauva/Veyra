import type { TopologyMapView } from "../api/types";
import type { AssistantEntry, PageReading } from "../assistant/entry";

/** Where the topology maps are explained, for "More about this page". */
const guide = "https://github.com/civauva/Veyra/blob/main/docs/adr/0078-topology-maps-apart-from-the-dependency-map.md";

/**
 * How a topology map stands: critical when a linked block has a critical alert, a warning for a warning, and a word
 * on what telemetry saw that the map does not draw.
 *
 * @param view - The map with how it stands.
 * @returns The line, and the part to start at.
 */
export function readTopologyMap(view: TopologyMapView): PageReading {
  const names = new Map(view.map.blocks.map((block) => [block.id, block.name]));
  const critical = view.blocks.filter((block) => block.state === "critical");
  const warning = view.blocks.filter((block) => block.state === "warning");
  const named = (list: typeof critical) => list.map((block) => names.get(block.id) ?? block.id).join(", ");

  if (critical.length > 0) {
    return {
      verdict: { headline: `${critical.length} critical.`, text: `Look at ${named(critical)} first.`, tone: "bad" },
      start: "side",
    };
  }

  if (warning.length > 0) {
    return {
      verdict: { headline: `${warning.length} with a warning.`, text: `${named(warning)} needs care.`, tone: "warn" },
      start: "side",
    };
  }

  if (view.suggestions.length > 0 || view.matches.length > 0) {
    const seen =
      view.suggestions.length > 0 ? `${view.suggestions.length} dependencies seen that the map does not draw.` : "";
    const link = view.matches.length > 0 ? `${view.matches.length} drawn-only blocks can be linked.` : "";

    return {
      verdict: {
        headline: "Healthy, and more was seen.",
        text: [seen, link].filter(Boolean).join(" "),
        tone: "ok",
      },
      start: "suggestions",
    };
  }

  const linked = view.map.blocks.some((block) => block.link !== null);

  return {
    verdict: {
      headline: linked ? "Healthy." : "Drawn only.",
      text: linked ? "No linked block has an open alert." : "No block is linked to telemetry yet.",
      tone: linked ? "ok" : "none",
    },
  };
}

/**
 * The Assistant's entry for one topology map (ADR 0071): the architecture as people keep it, with linked blocks'
 * health live, and what was seen that it does not draw.
 */
export const topologyMapAssistant: AssistantEntry<TopologyMapView> = {
  route: "topology-map",
  name: "Topology map",
  purpose: "A map of the architecture as people keep it, with the health of linked blocks live from telemetry.",
  question: (view) => `Is anything on ${view.map.name} unhealthy?`,
  about: (view) => `${view.map.blocks.length} blocks in ${view.map.zones.length} zones, kept by hand.`,
  parts: [
    {
      id: "head",
      icon: "state",
      title: "The map",
      says: "Its name, how many blocks are critical or warning, and who changed it last. Edit changes it, for those who may.",
    },
    {
      id: "suggestions",
      icon: "alert",
      title: "Seen, not drawn",
      says: "Dependencies telemetry saw that the map does not draw, and drawn-only blocks named like ones seen. Review (Detect while editing) adds, links, or dismisses them, one or all, and checks the map; nothing changes by itself.",
    },
    {
      id: "map",
      icon: "map",
      title: "Zones, blocks, and lines",
      says: "A card is a block, red or amber from its alerts, dashed when drawn only, dashed in red with how long it has been silent when it stopped reporting. A card or a line selects it; on a phone it is a list. While editing: select many, drag to move with snapping, resize from handles, right-click for more, Group and Arrange with a preview, Find, a minimap, and ? for shortcuts.",
    },
    {
      id: "side",
      icon: "list",
      title: "What needs you, or the selection",
      says: "The blocks with open alerts, or the selected block's link, figures, and Open, or a line's calls and Open its calls.",
    },
    {
      id: "lines",
      icon: "list",
      title: "On this map",
      says: "The selected block's lines on this map, with what was seen on each.",
      advanced: true,
    },
  ],
  read: readTopologyMap,
  more: {
    flow: [
      "People draw the map, or Group and Arrange it",
      "Linked blocks read the dependency map over the range",
      "Open alerts colour the cards",
    ],
    terms: [
      {
        term: "Linked",
        meaning: "A block that stands for a real block of the dependency map, so it shows its health.",
      },
      { term: "Drawn only", meaning: "A block or line telemetry does not see, such as a firewall; dashed." },
      { term: "Quiet", meaning: "A linked block with no telemetry for 7 days." },
      { term: "Pinned", meaning: "A block kept in place: Group and Arrange never move it." },
    ],
    guide,
  },
};
