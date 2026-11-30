import type { ComponentType } from "react";

import { lazyScreen } from "./lazyScreen";

import type { NavIconName } from "../ui/NavIcon";

/** Every destination in the app, by a name that does not change when its path or title does. */
export type RouteId =
  | "home"
  | "logs"
  | "traces"
  | "trace"
  | "metrics"
  | "services"
  | "hosts"
  | "databases"
  | "jobs"
  | "job"
  | "host"
  | "database"
  | "query"
  | "service"
  | "incidents"
  | "issues"
  | "issue"
  | "incident"
  | "alerts"
  | "alert"
  | "rule"
  | "integrations"
  | "integration-new"
  | "integration"
  | "keys"
  | "users"
  | "audit"
  | "notifications"
  | "settings"
  | "account";

/**
 * Where a route is reached from. Every look puts each `menu` route in its menu exactly once (a test checks it);
 * `account` is reached from the person's account menu, and `detail` from a row or a link on another screen.
 */
export type RoutePlace = "menu" | "account" | "detail";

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
  /** Whether only Admins may open it (ADR 0008); for others the path falls through to the home. */
  admin?: boolean;
  /** Whether only Admins and the people they let read the audit trail may open it (ADR 0041). */
  audit?: boolean;
  /** Its screen; left out only for the home, which each look brings. */
  screen?: ComponentType;
}

/** Every destination, in menu order. */
export const routes: AppRoute[] = [
  { id: "home", path: "/", title: "Home", icon: "home", place: "menu" },
  {
    id: "logs",
    path: "/logs",
    title: "Logs",
    icon: "logs",
    place: "menu",
    screen: lazyScreen(
      () => import("../logs/LogExplorer"),
      (module) => module.LogExplorer,
    ),
  },
  {
    id: "traces",
    path: "/traces",
    title: "Traces",
    icon: "traces",
    place: "menu",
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
    screen: lazyScreen(
      () => import("../traces/TraceScreen"),
      (module) => module.TraceScreen,
    ),
  },
  {
    id: "metrics",
    path: "/metrics",
    title: "Metrics",
    icon: "metrics",
    place: "menu",
    screen: lazyScreen(
      () => import("../metrics/MetricsScreen"),
      (module) => module.MetricsScreen,
    ),
  },
  {
    id: "services",
    path: "/resources/services",
    title: "Services",
    icon: "services",
    place: "menu",
    screen: lazyScreen(
      () => import("../resources/ServicesScreen"),
      (module) => module.ServicesScreen,
    ),
  },
  {
    id: "hosts",
    path: "/resources/hosts",
    title: "Hosts & containers",
    icon: "hosts",
    place: "menu",
    screen: lazyScreen(
      () => import("../resources/HostsScreen"),
      (module) => module.HostsScreen,
    ),
  },
  {
    id: "databases",
    path: "/resources/databases",
    title: "Databases",
    icon: "databases",
    place: "menu",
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
    screen: lazyScreen(
      () => import("../jobs/JobsScreen"),
      (module) => module.JobsScreen,
    ),
  },
  {
    id: "job",
    path: "/jobs/:id",
    title: "Job",
    icon: "jobs",
    place: "detail",
    screen: lazyScreen(
      () => import("../jobs/JobScreen"),
      (module) => module.JobScreen,
    ),
  },
  {
    id: "host",
    path: "/metrics/hosts/:host",
    title: "Host",
    icon: "metrics",
    place: "detail",
    screen: lazyScreen(
      () => import("../metrics/HostScreen"),
      (module) => module.HostScreen,
    ),
  },
  {
    id: "database",
    path: "/metrics/databases/:engine/:server",
    title: "Database server",
    icon: "metrics",
    place: "detail",
    screen: lazyScreen(
      () => import("../metrics/DatabaseScreen"),
      (module) => module.DatabaseScreen,
    ),
  },
  {
    id: "query",
    path: "/metrics/databases/:engine/:server/queries/:hash",
    title: "Query",
    icon: "metrics",
    place: "detail",
    screen: lazyScreen(
      () => import("../metrics/database/QueryScreen"),
      (module) => module.QueryScreen,
    ),
  },
  {
    id: "service",
    path: "/metrics/services/:service",
    title: "Service",
    icon: "metrics",
    place: "detail",
    screen: lazyScreen(
      () => import("../metrics/ServiceScreen"),
      (module) => module.ServiceScreen,
    ),
  },
  {
    id: "incidents",
    path: "/incidents",
    title: "Incidents",
    icon: "incidents",
    place: "menu",
    screen: lazyScreen(
      () => import("../incidents/IncidentsScreen"),
      (module) => module.IncidentsScreen,
    ),
  },
  {
    id: "incident",
    path: "/incidents/:id",
    title: "Incident",
    icon: "incidents",
    place: "detail",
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
    screen: lazyScreen(
      () => import("../issues/IssueScreen"),
      (module) => module.IssueScreen,
    ),
  },
  {
    id: "alerts",
    path: "/alerts",
    title: "Alerts",
    icon: "alerts",
    place: "menu",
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
    screen: lazyScreen(
      () => import("../alerts/RuleScreen"),
      (module) => module.RuleScreen,
    ),
  },
  {
    id: "integrations",
    path: "/integrations",
    title: "Integrations",
    icon: "integrations",
    place: "menu",
    admin: true,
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
    admin: true,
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
    admin: true,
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
    admin: true,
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
    admin: true,
    screen: lazyScreen(
      () => import("../users/UsersScreen"),
      (module) => module.UsersScreen,
    ),
  },
  // What applications record about who did what, kept apart from the logs (VEY-100, ADR 0041).
  {
    id: "audit",
    path: "/audit",
    title: "Audit trail",
    icon: "audit",
    place: "menu",
    audit: true,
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
    admin: true,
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
    admin: true,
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
