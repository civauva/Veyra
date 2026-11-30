import type { Look } from "../../app/look";
import { lazyScreen } from "../../app/lazyScreen";
import { OverviewScreen } from "../../overview/OverviewScreen";
import { consoleNav } from "./nav";
import { Shell } from "./Shell";

/**
 * Console: a dense operations console (VEY-69), the menu grouped by what people do, with the Overview as its home and
 * a Log explorer (VEY-74), a SQL Server screen (VEY-75), jobs and pipelines (ADR 0027), integrations with their wizard
 * and package page (ADR 0028), Alerts and an alert, Traces and a trace, Metrics, and Settings of its own (ADR 0029),
 * without Forecast's weather. It is the default look. Every screen but the home loads when first opened (VEY-119).
 */
export const consoleLook: Look = {
  id: "console",
  name: "Console",
  Shell,
  nav: consoleNav,
  screens: {
    home: OverviewScreen,
    logs: lazyScreen(
      () => import("./ConsoleLogs"),
      (module) => module.ConsoleLogs,
    ),
    traces: lazyScreen(
      () => import("./traces/ConsoleTraces"),
      (module) => module.ConsoleTraces,
    ),
    trace: lazyScreen(
      () => import("./traces/ConsoleTrace"),
      (module) => module.ConsoleTrace,
    ),
    metrics: lazyScreen(
      () => import("./metrics/ConsoleMetrics"),
      (module) => module.ConsoleMetrics,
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
