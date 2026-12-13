import type { AssistantEntry } from "../../../assistant/entry";

/** Where the guide is, for "More about this page". */
const guide = "https://github.com/civauva/Veyra/blob/main/docs/guides/deployment.md#settings";

/**
 * The Assistant's entry for Settings (ADR 0071): every setting of Veyra by section, edited by Admins and applied
 * without a restart.
 */
export const settingsAssistant: AssistantEntry<null> = {
  route: "settings",
  name: "Settings",
  purpose: "Every setting of Veyra, by section. Admins change them and they apply without a restart.",
  parts: [
    {
      id: "tools",
      icon: "search",
      title: "Find, History, Export, Import",
      says: "Find a setting by name across sections. History lists every saved change to revert; Admins export and import all settings as a file.",
    },
    {
      id: "sections",
      icon: "list",
      title: "Sections",
      says: "Data and retention, Logs, Agents, Sign-in and security, System, and more. A section opens its settings; a number counts its unsaved changes.",
    },
    {
      id: "content",
      icon: "settings",
      title: "The section's settings",
      says: "Each setting with what it does beside its control. Some sections hold their own pages, such as agents, databases, or log properties. Opened from an alert, it shows just that alert's rule; Every rule shows them all.",
    },
    {
      id: "save",
      icon: "action",
      title: "Unsaved changes",
      says: "Each change not saved yet. Discard drops them; Review and save shows what they do before saving.",
    },
  ],
  more: {
    flow: [],
    terms: [
      { term: "System", meaning: "What is set where Veyra is installed, in deploy/.env; it needs a restart." },
      {
        term: "Topology",
        meaning:
          "The dependency map's settings: systems for Group by system and teams' scope, hidden blocks, and blocks that are the same as another. What is drawn by hand is on the topology maps.",
      },
      {
        term: "Outdated agent",
        meaning:
          "An agent installed with an older Veyra. Its card on Agents gives the line that updates it on its machine, keeping its key and settings.",
      },
      {
        term: "Weekly digest",
        meaning:
          "An email once a week: alerts, new issues, the slowest services and routes, N+1s, failed and late jobs, disks, old backups, what database servers waited on, and Veyra's own use. Each part has a switch under Notifications and email.",
      },
      {
        term: "Agent usage",
        meaning:
          "What an agent's Collector uses on its machine over its last minute: CPU as a share of one core, and memory. The agent measures and sends it itself.",
      },
      { term: "Review", meaning: "What a change does, shown before it is saved." },
    ],
    guide,
  },
};
