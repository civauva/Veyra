import type { NavGroup } from "../../app/look";

/** The Forecast look's menu (VEY-26): the screens, then Admin at the foot of the sidebar. */
export const forecastNav: NavGroup[] = [
  {
    title: null,
    entries: [
      { route: "home" },
      { route: "logs" },
      { route: "traces" },
      { route: "metrics" },
      { route: "services" },
      { route: "front-ends" },
      { route: "hosts", label: "Hosts" },
      { route: "databases" },
      { route: "jobs", label: "Jobs" },
      { route: "uptime" },
      // The observed dependency map and the topology maps people keep (ADR 0078).
      { route: "dependencies" },
      { route: "topology" },
      { route: "incidents" },
      { route: "issues" },
      { route: "alerts" },
      { route: "advice" },
    ],
  },
  {
    title: "Admin",
    entries: [
      { route: "integrations" },
      { route: "keys" },
      { route: "users" },
      { route: "audit" },
      { route: "notifications" },
      { route: "settings" },
    ],
  },
];
