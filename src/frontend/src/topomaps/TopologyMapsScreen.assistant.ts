import type { TopologyMapSummary } from "../api/types";
import type { AssistantEntry } from "../assistant/entry";

/** Where the topology maps are explained, for "More about this page". */
const guide = "https://github.com/civauva/Veyra/blob/main/docs/adr/0078-topology-maps-apart-from-the-dependency-map.md";

/**
 * The Assistant's entry for `/topology` (ADR 0071): it opens the first map, so the page itself is only seen while
 * there is none, to make one.
 */
export const topologyMapsAssistant: AssistantEntry<TopologyMapSummary[]> = {
  route: "topology",
  name: "Topology",
  purpose: "The topology maps people keep: it opens the first one, or makes the first when there is none.",
  parts: [
    {
      id: "empty",
      icon: "map",
      title: "No topology map yet",
      says: "What a topology map is: the architecture as you mean it, with linked blocks live from telemetry.",
    },
    {
      id: "new",
      icon: "action",
      title: "Make a map",
      says: "A name makes an empty map and opens it to edit. Add from the dependency map grows one from what was seen.",
    },
  ],
  more: {
    flow: ["People draw the map", "Veyra keeps it with a version", "Linked blocks read the dependency map"],
    terms: [
      {
        term: "Topology map",
        meaning: "A map of zones, blocks, and lines kept by hand, apart from the dependency map.",
      },
      { term: "Dependency map", meaning: "The map drawn from telemetry: who calls whom, as seen." },
    ],
    guide,
  },
};
