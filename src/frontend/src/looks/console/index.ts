import type { Look } from "../../app/look";
import { lazyScreen } from "../../app/lazyScreen";
import { OverviewScreen } from "../../overview/OverviewScreen";
import { consoleNav } from "./nav";
import { Shell } from "./Shell";

/**
 * Explore, one component for its three tabs, so switching tabs keeps the screen instead of loading it again (ADR 0058).
 */
const explore = lazyScreen(
  () => import("./explore/ConsoleExplore"),
  (module) => module.ConsoleExplore,
);

/**
 * Console: a dense operations console (VEY-69), the menu grouped by what people do, with the Overview as its home and
 * Explore with its Logs, Traces, and Metrics tabs (ADR 0058), a SQL Server screen (VEY-75), jobs and pipelines (ADR 0027), integrations with their wizard
 * and package page (ADR 0028), Alerts and an alert, a trace, and Settings of its own (ADR 0029),
 * without Forecast's weather. It is the default look. Every screen but the home loads when first opened (VEY-119).
 */
export const consoleLook: Look = {
  id: "console",
  name: "Console",
  Shell,
  nav: consoleNav,
  screens: {
    home: OverviewScreen,
    // Logs, Traces, and Metrics are the tabs of one Explore screen (ADR 0058).
    logs: explore,
    traces: explore,
    trace: lazyScreen(
      () => import("./traces/ConsoleTrace"),
      (module) => module.ConsoleTrace,
    ),
    metrics: explore,
    // The menu lists hosts and containers apart (ADR 0058); the Forecast look keeps them in one list.
    hosts: lazyScreen(
      () => import("../../resources/HostsScreen"),
      (module) => module.HostsOnlyScreen,
    ),
    database: lazyScreen(
      () => import("./database/ConsoleDatabase"),
      (module) => module.ConsoleDatabase,
    ),
    jobs: lazyScreen(
      () => import("./jobs/ConsoleJobs"),
      (module) => module.ConsoleJobs,
    ),
    job: lazyScreen(
      () => import("./jobs/ConsoleJob"),
      (module) => module.ConsoleJob,
    ),
    incidents: lazyScreen(
      () => import("./incidents/ConsoleIncidents"),
      (module) => module.ConsoleIncidents,
    ),
    incident: lazyScreen(
      () => import("./incidents/ConsoleIncident"),
      (module) => module.ConsoleIncident,
    ),
    issues: lazyScreen(
      () => import("./issues/ConsoleIssues"),
      (module) => module.ConsoleIssues,
    ),
    issue: lazyScreen(
      () => import("./issues/ConsoleIssue"),
      (module) => module.ConsoleIssue,
    ),
    alerts: lazyScreen(
      () => import("./ConsoleAlerts"),
      (module) => module.ConsoleAlerts,
    ),
    alert: lazyScreen(
      () => import("./alerts/ConsoleAlert"),
      (module) => module.ConsoleAlert,
    ),
    integrations: lazyScreen(
      () => import("./integrations/ConsoleIntegrations"),
      (module) => module.ConsoleIntegrations,
    ),
    "integration-new": lazyScreen(
      () => import("./integrations/ConsoleIntegrationNew"),
      (module) => module.ConsoleIntegrationNew,
    ),
    integration: lazyScreen(
      () => import("./integrations/ConsoleIntegration"),
      (module) => module.ConsoleIntegration,
    ),
    settings: lazyScreen(
      () => import("./settings/ConsoleSettings"),
      (module) => module.ConsoleSettings,
    ),
  },
};
