import { Link, useSearchParams } from "react-router";

import { api } from "../api/client";
import { useAssistantPage } from "../assistant";
import type { ServiceRow } from "../api/types";
import { useShell } from "../app/shellContext";
import { useIsAdmin } from "../session/useIsAdmin";
import { formatRatio } from "../home/homeFormat";
import { formatSeconds } from "../metrics/metricFormat";
import { changeTone, changeWords, shortCount } from "./resourceFormat";
import { HealthPill, ResourceScreen, type ResourceColumn, type ResourceFilter } from "./ResourceScreen";
import { ThingName } from "../things/ThingName";
import { listQuery } from "./listQuery";
import { MiniLine } from "./MiniLine";
import { carryTime } from "../time/carryTime";
import { explorePath, exploreWith } from "../explore/exploreAddress";
import { useResourcePages } from "./useResourcePages";
import { fineOf, needYouFigure, useNeedsYou, withNeedsYou } from "./needsYou";
import { useThingCounts } from "../things/useThingCounts";
import { servicesAssistant } from "./ServicesScreen.assistant";

const filters: ResourceFilter[] = [
  {
    name: "health",
    label: "Health",
    options: [
      { value: "", label: "Any" },
      { value: "critical", label: "Critical" },
      { value: "warning", label: "Warning" },
      { value: "ok", label: "Healthy" },
      { value: "silent", label: "Silent" },
    ],
  },
  {
    name: "sort",
    label: "Sort",
    options: [
      { value: "worst", label: "Worst first" },
      { value: "name", label: "By name" },
    ],
  },
];

/**
 * A service's page, keeping the time range the list was read over.
 *
 * @param row - The service.
 * @param params - The list's query.
 * @returns The path.
 */
function servicePath(row: ServiceRow, params: URLSearchParams): string {
  return carryTime(`/services/${encodeURIComponent(row.name)}`, params);
}

/**
 * The list's columns. The requests line opens the service, as its name does (ADR 0058).
 *
 * @param params - The list's query, whose time range the links keep.
 * @returns The columns.
 */
function columnsOf(params: URLSearchParams): ResourceColumn<ServiceRow>[] {
  return [
    { title: "Service", cell: (row) => <ThingName kind="service" name={row.name} /> },
    { title: "Health", cell: (row) => <HealthPill health={row.health} silent={row.silent} name={row.name} /> },
    { title: "Req / min", numeric: true, cell: (row) => shortCount(row.requestsPerMinute) },
    { title: "p95", numeric: true, cell: (row) => formatSeconds(row.p95Seconds) },
    {
      title: "Errors",
      numeric: true,
      cell: (row) => (
        <Link
          className={row.health === "Critical" ? "rs-bad rs-cell-link" : "rs-cell-link"}
          to={carryTime(exploreWith("traces", { service: row.name, show: "failed" }), params)}
          aria-label={`Failed traces of ${row.name}: ${formatRatio(row.errorRatio)} errors`}
        >
          {formatRatio(row.errorRatio)}
        </Link>
      ),
    },
    { title: "Instances", numeric: true, wide: true, advanced: true, cell: (row) => row.instances },
    {
      title: "Runs on",
      wide: true,
      advanced: true,
      cell: (row) => (
        <span className="rs-muted">
          {row.hosts.length === 0
            ? "—"
            : row.hosts.map((host, index) => (
                <span key={host}>
                  {index > 0 && ", "}
                  <Link className="rs-cell-link" to={`/hosts/${encodeURIComponent(host)}`}>
                    {host}
                  </Link>
                </span>
              ))}
        </span>
      ),
    },
    {
      title: "Requests",
      wide: true,
      advanced: true,
      cell: (row) => (
        <MiniLine
          values={row.requests}
          tone={row.health === "Critical" ? "bad" : "ok"}
          title={`Requests of ${row.name}`}
          format={(value) => `${shortCount(value)}/min`}
          lead={{ href: servicePath(row, params), says: "Click to open the service" }}
        />
      ),
    },
  ];
}

/**
 * Resources → Services (ADR 0022): every service that sends telemetry, worst first, with its requests, latency,
 * errors, instances, and where it runs; services that went silent stay listed. Figures and order come from the server.
 */
export function ServicesScreen() {
  const [params] = useSearchParams();
  const { status, time } = useShell();
  const needs = useNeedsYou(params);
  const query = listQuery(params, time, status.environment, ["health", "sort", "search"]);
  const list = useResourcePages(`${query.key}|${needs ? "needs-you" : "every"}`, (cursor, signal) =>
    api.resourceServices({ ...withNeedsYou(query.request(), needs), cursor }, signal),
  );
  const counts = useThingCounts(status.environment).counts;
  const admin = useIsAdmin();
  const header = list.header;
  const troubled = header ? header.critical + header.warning : 0;
  // The menu counts every service the person sees, as the list does before its health and search (ADR 0058).
  const fine = needs && !params.get("search") ? fineOf(counts?.services ?? null, list) : null;

  // In Simple the header counts what needs you; the fine ones are added back, so the reading knows every service.
  useAssistantPage(
    servicesAssistant,
    !needs
      ? header
      : header && fine !== null
        ? { ...header, total: header.total + fine, healthy: header.healthy + fine }
        : null,
    null,
  );

  return (
    <ResourceScreen
      // In Simple one item is one that needs you, not the only service.
      openOnlyItem={!needs}
      fine={fine}
      title="Services"
      actions={
        // A service sends its telemetry with an ingestion key; Admins make one on Ingestion keys (VEY-83).
        admin ? (
          <Link className="button primary" to="/keys">
            Connect a service
          </Link>
        ) : undefined
      }
      intro="Every service that sends telemetry under its service name, worst first. Health comes from the alert rules; a service's page also shows the uptime checks that watch it."
      state={
        header && troubled > 0
          ? {
              words: `${header.critical} critical · ${header.warning} warning`,
              tone: header.critical > 0 ? "bad" : "warn",
              to: `/alerts?${new URLSearchParams({ state: "open" }).toString()}`,
            }
          : null
      }
      figures={
        // Simple lists what needs you, so its figures over the list would leave the rest out: it says how many need
        // you and how many more are fine instead (VEY-242).
        needs
          ? header
            ? [
                needYouFigure(
                  list.total,
                  fine,
                  "Services with an open critical alert or warning, or that sent nothing for 2 hours. Advanced lists every service with its requests, errors, and latency.",
                ),
              ]
            : []
          : header
            ? [
                {
                  label: "Services healthy",
                  value: (
                    <>
                      {header.healthy} <small>/ {header.total}</small>
                    </>
                  ),
                  detail: `${header.critical} critical · ${header.warning} warning · ${header.silent} silent`,
                  tone: header.critical > 0 ? "bad" : troubled > 0 ? "warn" : undefined,
                  help: "Services without an open alert, of every service the filters keep. Silent services sent nothing for 2 hours.",
                  to:
                    header.critical > 0
                      ? "/services?health=critical"
                      : header.warning > 0
                        ? "/services?health=warning"
                        : header.silent > 0
                          ? "/services?health=silent"
                          : undefined,
                },
                {
                  advanced: true,
                  label: "Requests",
                  value: shortCount(header.requests),
                  detail: (
                    <span className={`rs-${changeTone(header.requestsChange, false)}`}>
                      {changeWords(header.requestsChange)}
                    </span>
                  ),
                  help: "HTTP requests the services answered in the time range, against the period of the same length before it.",
                  to: explorePath("traces"),
                },
                {
                  label: "Error rate",
                  value: formatRatio(header.errorRatio),
                  detail: (
                    <span className={`rs-${changeTone(header.errorRatioChange, true)}`}>
                      {changeWords(header.errorRatioChange, true)}
                    </span>
                  ),
                  tone: changeTone(header.errorRatioChange, true) === "bad" ? "bad" : undefined,
                  help: "The share of requests answered with a server error (5xx) in the time range, and its change in percentage points.",
                  to: exploreWith("traces", { show: "failed" }),
                },
                {
                  label: "p95 latency",
                  value: formatSeconds(header.p95Seconds),
                  detail: (
                    <span className={`rs-${changeTone(header.p95Change, true)}`}>{changeWords(header.p95Change)}</span>
                  ),
                  help: "95 of every 100 requests were answered faster than this, across the services, in the time range.",
                  to: exploreWith("traces", { show: "slow", order: "worst" }),
                },
                {
                  advanced: true,
                  label: "Instances",
                  value: header.instances,
                  detail: `on ${header.hosts} ${header.hosts === 1 ? "host" : "hosts"}`,
                  help: "Running copies of the services, from their service.instance.id, and the hosts they run on.",
                  to: "/hosts",
                },
              ]
            : []
      }
      // Simple lists what needs you, worst first, so it has no health or order to choose.
      filters={needs ? [] : filters}
      find="Find a service"
      listName={needs ? "Services that need you" : "Services"}
      listHelp="Every service, worst first: critical, warning, silent ones, then the rest. Open one for its requests, errors, and traces."
      columns={columnsOf(params)}
      items={list.items}
      keyOf={(row) => `${row.environment ?? ""}/${row.name}`}
      linkOf={(row) => servicePath(row, params)}
      total={list.total}
      note="A service is silent when nothing arrived for 2 hours."
      more={list.more}
      loading={list.loading}
      error={list.error}
      onMore={list.loadMore}
    />
  );
}
