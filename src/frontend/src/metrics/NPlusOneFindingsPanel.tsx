import { Link } from "react-router";

import type { NPlusOneFinding, NPlusOneFindings } from "../api/types";
import { formatClockTime } from "./metricFormat";
import { PanelName } from "./TileName";
import { SensitiveText } from "../ui/HiddenValue";

/** How long before a finding was last found its traces are opened from, as the reads look 15 minutes back. */
const lookBackMs = 15 * 60 * 1000;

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
 * gone, or back. Each opens the route's traces from when it was last found.
 *
 * @param props - The service, its findings, and the time now.
 * @returns The panel, for the Advanced view.
 */
export function NPlusOneFindingsPanel({ service, findings, error, now = new Date() }: NPlusOneFindingsPanelProps) {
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
        <p className="metrics-empty">Reading the findings…</p>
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
        <table className="route-table n-plus-one-findings">
          <thead>
            <tr>
              <th scope="col">Route and statement</th>
              <th scope="col" className="number">
                Most in a request
              </th>
              <th scope="col">Found since</th>
              <th scope="col">State</th>
            </tr>
          </thead>
          <tbody>
            {findings.findings.map((finding, index) => (
              <FindingRow
                // A hidden statement reads the same as the next hidden one (ADR 0047), so its place keeps the key apart.
                key={`${index} ${finding.environment ?? ""} ${finding.method ?? ""} ${finding.route} ${finding.statement}`}
                service={service}
                finding={finding}
                now={now}
              />
            ))}
          </tbody>
        </table>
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

/** One finding: its route and statement, which open the route's traces, its figures, and its state. */
function FindingRow({ service, finding, now }: { service: string; finding: NPlusOneFinding; now: Date }) {
  const to = new Date(new Date(finding.lastSeen).getTime() + 60_000).toISOString();
  const from = new Date(new Date(finding.lastSeen).getTime() - lookBackMs).toISOString();
  const traces = new URLSearchParams({ service, from, to });

  if (finding.route !== "(none)") {
    traces.append("attribute", `http.route:${finding.route}`);
  }

  if (finding.environment) {
    traces.append("environment", finding.environment);
  }

  const route = `${finding.method ? `${finding.method} ` : ""}${finding.route}`;

  return (
    <tr className={finding.goneAt ? "n-plus-one-gone" : undefined}>
      <th scope="row">
        <Link to={`/traces?${traces.toString()}`}>
          <code>{route}</code>
        </Link>
        <SensitiveText value={finding.statement} className="n-plus-one-statement">
          <code className="n-plus-one-statement">{finding.statement}</code>
        </SensitiveText>
        {finding.environment && <small>{finding.environment}</small>}
      </th>
      <td data-label="Most in a request" className="number">
        {finding.mostCalls}
        {finding.latestCalls !== finding.mostCalls && <small> · latest {finding.latestCalls}</small>}
      </td>
      <td data-label="Found since">{formatClockTime(finding.firstSeen, now)}</td>
      <td data-label="State">{stateOf(finding, now)}</td>
    </tr>
  );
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
