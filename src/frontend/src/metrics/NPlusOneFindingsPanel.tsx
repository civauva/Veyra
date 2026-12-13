import { Link, useSearchParams } from "react-router";

import type { NPlusOneFinding, NPlusOneFindings } from "../api/types";
import { formatClockTime } from "./metricFormat";
import { PanelName } from "./TileName";
import { SensitiveText } from "../ui/HiddenValue";
import { BusyBox } from "../ui/BusyBox";
import { DataTable, type TableColumn } from "../ui/instruments";
import { routeKey, routePagePath } from "./routeAddress";

/** Props for {@link NPlusOneFindingsPanel}. */
export interface NPlusOneFindingsPanelProps {
  /** The service. */
  service: string;
  /** Its stored findings, or null while they are read. */
  findings: NPlusOneFindings | null;
  /** What went wrong reading them, or null. */
  error: string | null;
  /** The current time, for today and yesterday. */
  now?: Date;
}

/**
 * A service's stored N+1s (VEY-99, ADR 0039): each route and statement the reads every five minutes found one request
 * running ten times or more in the range, since when, the most calls in one request, and whether it is still found,
 * gone, or back. Each opens the route's own page (ADR 0058) around when it was last seen, in its environment, where
 * its requests and their calls are.
 *
 * @param props - The service, its findings, and the time now.
 * @returns The panel, for the Advanced view.
 */
export function NPlusOneFindingsPanel({ service, findings, error, now = new Date() }: NPlusOneFindingsPanelProps) {
  const [params] = useSearchParams();
  const rows = findings?.findings ?? [];
  const columns: TableColumn<NPlusOneFinding>[] = [
    {
      key: "route",
      title: "Route and statement",
      main: true,
      cell: (finding) => (
        // The route with its environment on one line, the statement it repeats under it (VEY-241).
        <span className="n-plus-one-what">
          <span className="n-plus-one-route">
            <code>{routeKey(finding)}</code>
            {finding.environment && <small className="n-plus-one-env">{finding.environment}</small>}
          </span>
          <SensitiveText value={finding.statement} className="n-plus-one-statement">
            <code className="n-plus-one-statement">{finding.statement}</code>
          </SensitiveText>
        </span>
      ),
    },
    {
      key: "most",
      title: "Most in a request",
      align: "end",
      cell: (finding) => (
        <>
          {finding.mostCalls}
          {finding.latestCalls !== finding.mostCalls && <small> · latest {finding.latestCalls}</small>}
        </>
      ),
    },
    { key: "since", title: "Found since", priority: 2, cell: (finding) => formatClockTime(finding.firstSeen, now) },
    { key: "state", title: "State", cell: (finding) => stateOf(finding, now) },
  ];

  return (
    <section data-panel className="metric-panel wide" aria-labelledby="service-n-plus-one">
      <div className="metric-panel-head">
        <PanelName id="service-n-plus-one" name="N+1 findings">
          Every five minutes Veyra reads the newest traces of the busiest services and keeps each statement one request
          ran ten or more times: when it was first found, the most calls in one request, and whether it is still found.
          A finding is gone once a read of the service no longer finds it, so a fix shows here after it is deployed.
        </PanelName>
      </div>
      {error ? (
        <p className="metrics-empty">Could not read the findings: {error}</p>
      ) : findings === null ? (
        <BusyBox variant="inline" message="Reading the findings…" />
      ) : findings.findings.length === 0 ? (
        <p className="metrics-empty" data-panel-empty>
          {findings.kept ? (
            "No N+1 was found in this range."
          ) : (
            <>
              Findings are not kept, so nothing new is found. An Admin turns on <b>Keep findings</b> under N+1 queries
              in <Link to="/settings?section=Rules">Settings</Link>.
            </>
          )}
        </p>
      ) : (
        <div className="n-plus-one-findings">
          <DataTable
            label="N+1 findings"
            columns={columns}
            rows={rows}
            // A hidden statement reads the same as the next hidden one (ADR 0047), so its place keeps the key apart.
            rowKey={(finding) =>
              `${rows.indexOf(finding)} ${finding.environment ?? ""} ${routeKey(finding)} ${finding.statement}`
            }
            row={(finding) => ({
              href: findingPath(service, finding, params),
              says: "Click to open the route when it was last found",
            })}
            sort={null}
          />
        </div>
      )}
      {findings && !findings.kept && findings.findings.length > 0 && (
        <p className="metrics-empty">
          Findings are not kept now, so these are from before. An Admin turns on <b>Keep findings</b> in{" "}
          <Link to="/settings?section=Rules">Settings</Link>.
        </p>
      )}
    </section>
  );
}

/** How long before a finding's last sighting its route's page opens, so the requests that showed it are in the window. */
const beforeLastSeenMs = 15 * 60_000;

/** How long after its last sighting, so the read that found it is inside too. */
const afterLastSeenMs = 60_000;

/**
 * Where a finding leads: its route's page around when it was last seen, from a quarter of an hour before to a minute
 * after, in the finding's own environment, so its requests are there whatever range the panel shows.
 *
 * @param service - The service.
 * @param finding - The finding.
 * @param params - The address now, for the environment when the finding names none.
 * @returns The route page's address.
 */
export function findingPath(service: string, finding: NPlusOneFinding, params: URLSearchParams): string {
  const lastSeen = Date.parse(finding.lastSeen);
  const query = new URLSearchParams({
    from: new Date(lastSeen - beforeLastSeenMs).toISOString(),
    to: new Date(lastSeen + afterLastSeenMs).toISOString(),
  });
  const environment = finding.environment ?? params.get("environment");

  if (environment) {
    query.set("environment", environment);
  }

  return `${routePagePath(service, finding)}?${query.toString()}`;
}

/**
 * Whether a finding is still found, gone, or back, in words.
 *
 * @param finding - The finding.
 * @param now - The current time.
 * @returns For example `Still found`, `Gone since Today 09:05`, or `Back since Yesterday 14:00`.
 */
export function stateOf(finding: NPlusOneFinding, now: Date): string {
  if (finding.goneAt) {
    return `Gone since ${formatClockTime(finding.goneAt, now)}`;
  }

  return finding.cameBackAt ? `Back since ${formatClockTime(finding.cameBackAt, now)}` : "Still found";
}
