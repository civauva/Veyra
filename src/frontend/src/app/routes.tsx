import type { ComponentType } from "react";

import { lazyScreen } from "./lazyScreen";

import type { AccessAreaName } from "../api/types";
import type { NavIconName } from "../ui/NavIcon";

/** Every destination in the app, by a name that does not change when its path or title does. */
export type RouteId =
  | "home"
  | "dependencies"
  | "topology"
  | "topology-map"
  | "logs"
  | "traces"
  | "trace"
  | "metrics"
  | "inventory"
  | "services"
  | "front-ends"
  | "containers"
  | "container"
  | "hosts"
  | "databases"
  | "jobs"
  | "job"
  | "uptime"
  | "uptime-check"
  | "host"
  | "database"
  | "query"
  | "service"
  | "service-route"
  | "incidents"
  | "issues"
  | "issue"
  | "advice"
  | "incident"
  | "alerts"
  | "alert"
  | "rule"
  | "log-rule"
  | "integrations"
  | "integration-new"
  | "integration"
  | "keys"
  | "users"
  | "team"
  | "person"
  | "audit"
  | "notifications"
  | "settings"
  | "account";

/**
 * Where a route is reached from. Every look puts each `menu` route in its menu exactly once (a test checks it);
 * `look` is a menu route only some looks list, such as Console's Inventory and Containers (ADR 0058), at most once;
 * `account` is reached from the person's account menu, and `detail` from a row or a link on another screen.
 */
export type RoutePlace = "menu" | "look" | "account" | "detail";

/** One destination (ADR 0021): the same path in every look, so a shared link opens in whatever look the reader uses. */
export interface AppRoute {
  /** Its stable name. */
  id: RouteId;
  /** Its path, with React Router parameters; "/" is the home. */
  path: string;
  /** Its name in a menu, unless a look names it otherwise. */
  title: string;
  /** Its picture in a menu. */
  icon: NavIconName;
  /** Where it is reached from. */
  place: RoutePlace;
  /**
   * The area it belongs to (ADR 0047): a person whose teams leave the area at none does not see it in the menu and
   * cannot open it. Left out for what everyone signed in may open, such as their own account.
   */
  area?: AccessAreaName;
  /** Its screen; left out only for the home, which each look brings. */
  screen?: ComponentType;
}

/**
 * Every destination, in menu order. Logs, Traces, and Metrics are Explore's tabs (ADR 0058), under /explore; a trace
 * keeps its own page at /traces/:traceId.
 */
export const routes: AppRoute[] = [
  { id: "home", path: "/", title: "Home", icon: "home", place: "menu", area: "overview" },
  // The observed dependency map and the topology maps people keep, each with its own page (ADR 0078).
  {
    id: "dependencies",
    path: "/dependencies",
    title: "Dependency map",
    icon: "metrics",
    place: "menu",
    area: "topology",
    screen: lazyScreen(
      () => import("../dependencies/DependencyMapScreen"),
      (module) => module.DependencyMapScreen,
    ),
  },
  {
    id: "topology",
    path: "/topology",
    title: "Topology",
    icon: "metrics",
    place: "menu",
    area: "topology-maps",
    screen: lazyScreen(
      () => import("../topomaps/TopologyMapsScreen"),
      (module) => module.TopologyMapsScreen,
    ),
  },
  {
    id: "topology-map",
    path: "/topology/:map",
    title: "Topology map",
    icon: "metrics",
    place: "detail",
    area: "topology-maps",
    screen: lazyScreen(
      () => import("../topomaps/TopologyMapScreen"),
      (module) => module.TopologyMapScreen,
    ),
  },
  {
    id: "logs",
    path: "/explore/logs",
    title: "Logs",
    icon: "logs",
    place: "menu",
    area: "logs",
    screen: lazyScreen(
      () => import("../logs/LogExplorer"),
      (module) => module.LogExplorer,
    ),
  },
  {
    id: "traces",
    path: "/explore/traces",
    title: "Traces",
    icon: "traces",
    place: "menu",
    area: "traces",
    screen: lazyScreen(
      () => import("../traces/TracesScreen"),
      (module) => module.TracesScreen,
    ),
  },
  {
    id: "trace",
    path: "/traces/:traceId",
    title: "Trace",
    icon: "traces",
    place: "detail",
    area: "traces",
    screen: lazyScreen(
      () => import("../traces/TraceScreen"),
      (module) => module.TraceScreen,
    ),
  },
  {
    id: "metrics",
    path: "/explore/metrics",
    title: "Metrics",
    icon: "metrics",
    place: "menu",
    area: "metrics",
    screen: lazyScreen(
      () => import("../metrics/MetricsScreen"),
      (module) => module.MetricsScreen,
    ),
  },
  {
    id: "inventory",
    path: "/inventory",
    title: "Inventory",
    icon: "services",
    place: "look",
    area: "overview",
    screen: lazyScreen(
      () => import("../resources/InventoryScreen"),
      (module) => module.InventoryScreen,
    ),
  },
  {
    id: "services",
    path: "/services",
    title: "Services",
    icon: "services",
    place: "menu",
    area: "metrics",
    screen: lazyScreen(
      () => import("../resources/ServicesScreen"),
      (module) => module.ServicesScreen,
    ),
  },
  {
    id: "front-ends",
    path: "/front-ends",
    title: "Front ends",
    icon: "globe",
    place: "menu",
    area: "metrics",
    screen: lazyScreen(
      () => import("../frontends/FrontEndsScreen"),
      (module) => module.FrontEndsScreen,
    ),
  },
  {
    id: "hosts",
    path: "/hosts",
    title: "Hosts",
    icon: "hosts",
    place: "menu",
    area: "metrics",
    screen: lazyScreen(
      () => import("../resources/HostsScreen"),
      (module) => module.HostsScreen,
    ),
  },
  {
    id: "containers",
    path: "/containers",
    title: "Containers",
    icon: "hosts",
    place: "look",
    area: "metrics",
    screen: lazyScreen(
      () => import("../resources/HostsScreen"),
      (module) => module.ContainersScreen,
    ),
  },
  {
    id: "container",
    path: "/containers/:host/:name/:area?",
    title: "Container",
    icon: "hosts",
    place: "detail",
    area: "metrics",
    screen: lazyScreen(
      () => import("../metrics/ContainerScreen"),
      (module) => module.ContainerScreen,
    ),
  },
  {
    id: "databases",
    path: "/databases",
    title: "Databases",
    icon: "databases",
    place: "menu",
    area: "databases",
    screen: lazyScreen(
      () => import("../resources/DatabasesScreen"),
      (module) => module.DatabasesScreen,
    ),
  },
  {
    id: "jobs",
    path: "/jobs",
    title: "Jobs & pipelines",
    icon: "jobs",
    place: "menu",
    area: "jobs",
    screen: lazyScreen(
      () => import("../jobs/JobsScreen"),
      (module) => module.JobsScreen,
    ),
  },
  {
    id: "job",
    path: "/jobs/:id/:area?",
    title: "Job",
    icon: "jobs",
    place: "detail",
    area: "jobs",
    screen: lazyScreen(
      () => import("../jobs/JobScreen"),
      (module) => module.JobScreen,
    ),
  },
  {
    id: "uptime",
    path: "/checks",
    title: "Uptime checks",
    icon: "uptime",
    place: "menu",
    area: "uptime",
    screen: lazyScreen(
      () => import("../uptime/UptimeScreen"),
      (module) => module.UptimeScreen,
    ),
  },
  {
    id: "uptime-check",
    path: "/checks/:id/:area?",
    title: "Uptime check",
    icon: "uptime",
    place: "detail",
    area: "uptime",
    screen: lazyScreen(
      () => import("../uptime/CheckScreen"),
      (module) => module.CheckScreen,
    ),
  },
  {
    id: "host",
    path: "/hosts/:host/:area?",
    title: "Host",
    icon: "metrics",
    place: "detail",
    area: "metrics",
    screen: lazyScreen(
      () => import("../metrics/HostScreen"),
      (module) => module.HostScreen,
    ),
  },
  {
    id: "database",
    path: "/databases/:engine/:server/:area?",
    title: "Database server",
    icon: "metrics",
    place: "detail",
    area: "databases",
    screen: lazyScreen(
      () => import("../metrics/DatabaseScreen"),
      (module) => module.DatabaseScreen,
    ),
  },
  {
    id: "query",
    path: "/databases/:engine/:server/queries/:hash",
    title: "Query",
    icon: "metrics",
    place: "detail",
    area: "databases",
    screen: lazyScreen(
      () => import("../metrics/database/QueryScreen"),
      (module) => module.QueryScreen,
    ),
  },
  {
    id: "service",
    path: "/services/:service/:area?",
    title: "Service",
    icon: "metrics",
    place: "detail",
    area: "metrics",
    screen: lazyScreen(
      () => import("../metrics/ServiceScreen"),
      (module) => module.ServiceScreen,
    ),
  },
  // A route of a service, an item of its Routes area (ADR 0058): the service's row and strip stay above it.
  {
    id: "service-route",
    path: "/services/:service/routes/:route",
    title: "Route",
    icon: "metrics",
    place: "detail",
    area: "metrics",
    screen: lazyScreen(
      () => import("../metrics/RouteScreen"),
      (module) => module.RouteScreen,
    ),
  },
  {
    id: "incidents",
    path: "/incidents",
    title: "Incidents",
    icon: "incidents",
    place: "menu",
    area: "alerts",
    screen: lazyScreen(
      () => import("../incidents/IncidentsScreen"),
      (module) => module.IncidentsScreen,
    ),
  },
  {
    id: "incident",
    path: "/incidents/:id/:part?/:name?",
    title: "Incident",
    icon: "incidents",
    place: "detail",
    area: "alerts",
    screen: lazyScreen(
      () => import("../incidents/IncidentScreen"),
      (module) => module.IncidentScreen,
    ),
  },
  // Errors grouped by kind and place (VEY-98, ADR 0036).
  {
    id: "issues",
    path: "/issues",
    title: "Issues",
    icon: "issues",
    place: "menu",
    area: "issues",
    screen: lazyScreen(
      () => import("../issues/IssuesScreen"),
      (module) => module.IssuesScreen,
    ),
  },
  {
    id: "issue",
    path: "/issues/:id",
    title: "Issue",
    icon: "issues",
    place: "detail",
    area: "issues",
    screen: lazyScreen(
      () => import("../issues/IssueScreen"),
      (module) => module.IssueScreen,
    ),
  },
  // What could be better, and where: advice alerts, N+1, SQL Server findings, and tuning advice (VEY-208, ADR 0067).
  // The Overview's area opens it; the server leaves out the rows of the areas the person may not see.
  {
    id: "advice",
    path: "/advice",
    title: "Advice",
    icon: "advice",
    place: "menu",
    area: "overview",
    screen: lazyScreen(
      () => import("../advice/AdviceScreen"),
      (module) => module.AdviceScreen,
    ),
  },
  {
    id: "alerts",
    path: "/alerts",
    title: "Alerts",
    icon: "alerts",
    place: "menu",
    area: "alerts",
    screen: lazyScreen(
      () => import("../alerts/AlertsScreen"),
      (module) => module.AlertsScreen,
    ),
  },
  {
    id: "alert",
    path: "/alerts/:id",
    title: "Alert",
    icon: "alerts",
    place: "detail",
    area: "alerts",
    screen: lazyScreen(
      () => import("../alerts/AlertScreen"),
      (module) => module.AlertScreen,
    ),
  },
  // What a rule means and how to fix what it finds, for a warning without an alert of its own (VEY-83).
  {
    id: "rule",
    path: "/alerts/rules/:rule",
    title: "Rule",
    icon: "alerts",
    place: "detail",
    area: "alerts",
    screen: lazyScreen(
      () => import("../alerts/RuleScreen"),
      (module) => module.RuleScreen,
    ),
  },
  // An alert rule on a person's own log query (ADR 0060): "new", or a saved rule by its ID.
  {
    id: "log-rule",
    path: "/alerts/log-rules/:id",
    title: "Log rule",
    icon: "alerts",
    place: "detail",
    area: "alerts",
    screen: lazyScreen(
      () => import("../alerts/LogRuleScreen"),
      (module) => module.LogRuleScreen,
    ),
  },
  {
    id: "integrations",
    path: "/integrations",
    title: "Integrations",
    icon: "integrations",
    place: "menu",
    area: "integrations",
    screen: lazyScreen(
      () => import("../integrations/IntegrationsScreen"),
      (module) => module.IntegrationsScreen,
    ),
  },
  {
    id: "integration-new",
    path: "/integrations/sqlserver/new",
    title: "Add a SQL Server",
    icon: "integrations",
    place: "detail",
    area: "integrations",
    screen: lazyScreen(
      () => import("../integrations/IntegrationNewScreen"),
      (module) => module.IntegrationNewScreen,
    ),
  },
  {
    id: "integration",
    path: "/integrations/sqlserver/:id",
    title: "Integration",
    icon: "integrations",
    place: "detail",
    area: "integrations",
    screen: lazyScreen(
      () => import("../integrations/IntegrationScreen"),
      (module) => module.IntegrationScreen,
    ),
  },
  {
    id: "keys",
    path: "/keys",
    title: "Ingestion keys",
    icon: "keys",
    place: "menu",
    area: "settings",
    screen: lazyScreen(
      () => import("../keys/KeysScreen"),
      (module) => module.KeysScreen,
    ),
  },
  {
    id: "users",
    path: "/users",
    title: "Users",
    icon: "users",
    place: "menu",
    area: "users",
    screen: lazyScreen(
      () => import("../users/UsersScreen"),
      (module) => module.UsersScreen,
    ),
  },
  // A team: who is in it, what it sees, and which areas it opens (VEY-134, ADR 0047); "new" makes one.
  {
    id: "team",
    path: "/users/teams/:id",
    title: "Team",
    icon: "users",
    place: "detail",
    area: "users",
    screen: lazyScreen(
      () => import("../users/TeamScreen"),
      (module) => module.TeamScreen,
    ),
  },
  // What one person may see and open, and which of their teams gives each part (ADR 0047).
  {
    id: "person",
    path: "/users/people/:id",
    title: "Person",
    icon: "users",
    place: "detail",
    area: "users",
    screen: lazyScreen(
      () => import("../users/PersonAccessScreen"),
      (module) => module.PersonAccessScreen,
    ),
  },
  // What applications record about who did what, kept apart from the logs (VEY-100, ADR 0041).
  {
    id: "audit",
    path: "/audit",
    title: "Audit trail",
    icon: "audit",
    place: "menu",
    area: "audit-trail",
    screen: lazyScreen(
      () => import("../audit/AuditScreen"),
      (module) => module.AuditScreen,
    ),
  },
  {
    id: "notifications",
    path: "/notifications",
    title: "Notifications",
    icon: "notifications",
    place: "menu",
    area: "settings",
    screen: lazyScreen(
      () => import("../notifications/NotificationsScreen"),
      (module) => module.NotificationsScreen,
    ),
  },
  {
    id: "settings",
    path: "/settings",
    title: "Settings",
    icon: "settings",
    place: "menu",
    area: "settings",
    screen: lazyScreen(
      () => import("../settings/SettingsScreen"),
      (module) => module.SettingsScreen,
    ),
  },
  {
    id: "account",
    path: "/account",
    title: "Account",
    icon: "users",
    place: "account",
    screen: lazyScreen(
      () => import("../account/AccountScreen"),
      (module) => module.AccountScreen,
    ),
  },
];

/**
 * The route with a name.
 *
 * @param id - Its name.
 * @returns The route.
 */
export function routeById(id: RouteId): AppRoute {
  const route = routes.find((candidate) => candidate.id === id);

  if (!route) {
    throw new Error(`No route is named ${id}.`);
  }

  return route;
}
