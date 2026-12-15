import type { AssistantEntry } from "../assistant/entry";

/** What the dependency map page holds for its Assistant: nothing beyond the page itself. */
export type DependencyMapPage = Record<string, never>;

/**
 * The Assistant's entry for the dependency map's own page (ADR 0078): what Veyra sees calling what, and how a part of
 * it becomes a topology map.
 */
export const dependencyMapAssistant: AssistantEntry<DependencyMapPage> = {
  route: "dependencies",
  name: "Dependency map",
  purpose:
    "Every block seen in the range and who calls whom, from telemetry. Nothing on it is drawn by hand; it changes as your systems do.",
  parts: [
    {
      id: "head",
      icon: "state",
      title: "The page",
      says: "What the map is, and the way to the topology maps, which people draw and keep.",
    },
    {
      id: "map",
      icon: "chart",
      title: "The map",
      says: "Blocks by health, lines by the calls seen; one that stopped reporting is dashed in red and says how long it has been silent. Select a block or a group's heading to see its figures, what calls it, and what would break if it failed; select a line to see its calls. Admins hide a noisy block from its panel; the Hidden tray under the map shows it again.",
    },
    {
      id: "add",
      icon: "text",
      title: "Add to topology",
      says: "Adds the selected block or group, with what it calls or what calls it, to a topology map as linked blocks. For people whose teams may edit Topology maps.",
    },
  ],
  more: {
    flow: ["Traces, metrics, and agents", "Veyra counts calls per minute as spans are stored", "The map of the range"],
    terms: [
      { term: "Dependency map", meaning: "What Veyra sees: blocks and calls from telemetry, never edited by hand." },
      { term: "Topology map", meaning: "A map people draw and keep, with zones; its blocks can be linked to these." },
      { term: "Blast radius", meaning: "The callers that would break if the selected block failed." },
    ],
    guide: "https://github.com/civauva/Veyra/blob/main/docs/guides/topology.md",
  },
};
