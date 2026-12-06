import type { AlertDetails, AlertLatency } from "../api/types";
import { HelpTip } from "../ui/HelpTip";
import { RouteTable } from "./AlertBreakdowns";

/** Props for {@link SlowRoutes}. */
interface SlowRoutesProps {
  /** The latency alert. */
  alert: AlertDetails;
  /** Its request durations, with its routes. */
  latency: AlertLatency;
}

/**
 * The service's routes while the alert was open, slowest first, so a person sees which requests were slow. The rows
 * are the shared table's (ADR 0058); each opens its route's page.
 */
export function SlowRoutes({ alert, latency }: SlowRoutesProps) {
  return (
    <section className="glass alert-panel" aria-labelledby="alert-routes">
      <div className="alert-name">
        <h2 id="alert-routes" className="cap">
          Slowest routes during the alert
        </h2>
        <HelpTip label="Slowest routes">
          The service&apos;s routes while the alert was open, slowest first by their 95th percentile, with their
          requests per second and their share of 5xx answers. A p95 of 1 s or more is drawn red. A row opens the route.
        </HelpTip>
      </div>
      <RouteTable alert={alert} latency={latency} />
    </section>
  );
}
