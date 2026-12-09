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
      says: "Each setting with what it does beside its control. Some sections hold their own pages, such as agents, databases, or log properties.",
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
        term: "Map and city",
        meaning: "The Topology section arranges both: move blocks and groups, resize and rename groups, then Save.",
      },
      { term: "Review", meaning: "What a change does, shown before it is saved." },
    ],
    guide,
  },
};
