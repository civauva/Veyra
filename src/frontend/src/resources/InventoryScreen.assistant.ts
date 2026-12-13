import type { AssistantEntry, PageReading } from "../assistant/entry";

/** What the Inventory holds that its Assistant entry reads: how many things need the person, in Simple. */
export interface InventoryPage {
  /** Things with an open critical alert or warning, or that went silent. */
  needYou: number;
  /** How many more are fine; null when a search narrows the list, so the number is not known. */
  fine: number | null;
}

/** Where the guide is, for "More about this page". */
const guide = "https://github.com/civauva/Veyra/blob/main/docs/guides/navigation.md";

/**
 * How the Inventory stands now, from what Simple lists: the things that need the person.
 *
 * @param page - How many need the person, and how many more are fine.
 * @returns The line, and the list to start at when something needs the person.
 */
export function readInventory({ needYou, fine }: InventoryPage): PageReading {
  if (needYou > 0) {
    return {
      verdict: {
        headline: needYou === 1 ? "One thing needs you." : `${needYou} things need you.`,
        text: "Critical first, then warnings, then silent ones; each row opens the thing's page.",
        tone: "warn",
      },
      start: "list",
    };
  }

  return {
    verdict: {
      headline: "Nothing needs you.",
      text:
        fine === null
          ? "No thing has an open alert or went silent."
          : `${fine === 1 ? "The one thing Veyra watches is" : `All ${fine} things Veyra watches are`} fine.`,
      tone: "ok",
    },
  };
}

/**
 * The Assistant's entry for the Inventory (ADR 0071): everything Veyra watches, every kind together, worst first.
 */
export const inventoryAssistant: AssistantEntry<InventoryPage> = {
  route: "inventory",
  name: "Inventory",
  purpose: "Everything Veyra watches, every kind together, worst first, so nothing that needs you is missed.",
  parts: [
    {
      id: "state",
      icon: "state",
      title: "What it holds",
      says: "The name, with the kind it is narrowed to, and a sentence on what is listed and in what order.",
    },
    {
      id: "figures",
      icon: "figures",
      title: "Figures",
      says: "Simple counts what needs you and how many more are fine. Advanced shows a tile per kind; a tile narrows the list to it, and again widens it.",
    },
    {
      id: "filters",
      icon: "filter",
      title: "Find and filter",
      says: "In the list's card, under its title: find a thing by name. Advanced adds the health to list, such as only critical or only silent.",
    },
    {
      id: "list",
      icon: "table",
      title: "The things",
      says: "Worst first: critical, warning, silent, then the rest. A row opens the thing's page; what needs you opens the area its worst alert lights. A name an Admin gave it shows first, with its name in telemetry under it.",
    },
  ],
  read: readInventory,
  more: {
    flow: [
      "Services, hosts, containers, servers, jobs, and checks",
      "Their open alerts and last telemetry",
      "This list",
    ],
    terms: [
      { term: "Needs you", meaning: "An open critical alert or warning, or no telemetry for a while." },
      {
        term: "Silent",
        meaning: "Nothing arrived lately: 5 minutes for hosts and database servers, 2 hours for services.",
      },
    ],
    guide,
  },
};
