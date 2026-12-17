import type { NavGroup } from "../../app/look";

/**
 * The Console look's menu (ADR 0058): the Overview; one Inventory heading with an entry per kind of thing; the
 * person's pins; Explore; and Settings. The lists of problems are filed under the Overview, the three signals under
 * Explore, and the admin screens under Settings, each shown as tabs on its screens.
 */
export const consoleNav: NavGroup[] = [
  {
    title: null,
    entries: [{ route: "home", label: "Overview", section: ["incidents", "alerts", "issues", "advice"] }],
  },
  {
    title: "Inventory",
    all: "inventory",
    entries: [
      { route: "services" },
      { route: "front-ends" },
      { route: "databases" },
      { route: "hosts" },
      { route: "containers" },
      { route: "jobs", label: "Jobs" },
      { route: "uptime", label: "Checks" },
    ],
  },
  // The observed dependency map and the topology maps people keep (ADR 0078).
  {
    title: "Maps",
    entries: [{ route: "dependencies" }, { route: "topology" }],
  },
  { title: "Pinned", entries: [], pinned: true },
  {
    title: null,
    entries: [
      { route: "logs", label: "Explore", section: ["logs", "traces", "metrics"], ownTabs: true },
      {
        route: "settings",
        section: ["settings", "integrations", "keys", "users", "notifications", "audit"],
      },
    ],
  },
];
