import { api } from "../api/client";
import type { MetricRange, WebVital, WebVitalRating } from "../api/types";
import { formatSeconds } from "./metricFormat";
import { FigureName, PanelName } from "./TileName";
import { useMetricData } from "./useMetricData";

/** What each vital measures and how Google rates it, for its question mark. */
const explanations: Record<string, string> = {
  LCP: "Largest Contentful Paint: how long until the page's main content was shown. Good up to 2.5 s, poor above 4 s.",
  INP: "Interaction to Next Paint: how long the page took to answer a click, tap, or key. Good up to 200 ms, poor above 500 ms.",
  CLS: "Cumulative Layout Shift: how much the page moved while it loaded, as a score. Good up to 0.1, poor above 0.25.",
  TTFB: "Time to First Byte: how long until the server's first byte arrived. Good up to 800 ms, poor above 1.8 s.",
};

/** The order the vitals are shown in. */
const order = ["LCP", "INP", "CLS", "TTFB"];

/** How each rating reads, and the class that colours it. */
const ratings: Record<WebVitalRating, { words: string; tone: string }> = {
  Good: { words: "good", tone: "good" },
  NeedsImprovement: { words: "needs improvement", tone: "warn" },
  Poor: { words: "poor", tone: "bad" },
};

/**
 * A vital's value as people read it: times in ms or s, CLS as a score.
 *
 * @param vital - The vital.
 * @returns For example `1.9 s`, `180 ms`, `0.04`, or `—`.
 */
export function formatVital(vital: WebVital | undefined): string {
  if (!vital || vital.p75 === null) {
    return "—";
  }

  return vital.unit === "ms" ? formatSeconds(vital.p75 / 1000) : vital.p75.toFixed(2);
}

/** Props for {@link WebVitalsPanel}. */
export interface WebVitalsPanelProps {
  /** The browser app's service. */
  service: string;
  /** Its environment, or null for every one. */
  environment: string | null;
  /** The range the screen shows. */
  range: MetricRange;
  /** Advanced shows each page; Simple only the app's four figures. */
  advanced: boolean;
}

/**
 * A browser app's Core Web Vitals (ADR 0042): LCP, INP, CLS, and TTFB at the 75th percentile, rated as Google rates a
 * site, for the whole app, and in Advanced per page. Shows nothing for a service that sends none.
 *
 * @returns The figures, and the pages in Advanced.
 */
export function WebVitalsPanel({ service, environment, range, advanced }: WebVitalsPanelProps) {
  const { data } = useMetricData(`web-vitals-${service}-${environment ?? ""}-${range}`, (signal) =>
    api.webVitals(service, environment, range, signal),
  );

  if (!data || data.app.length === 0) {
    return null;
  }

  const byName = new Map(data.app.map((vital) => [vital.name, vital]));

  return (
    <section className="web-vitals" aria-labelledby="service-web-vitals">
      <PanelName id="service-web-vitals" name="Web Vitals">
        How the app feels to its visitors, measured in their browsers: three of every four page loads were at least this
        good, as Google rates a site. A figure in amber needs improvement; red is poor.
      </PanelName>
      <dl className="metrics-strip">
        {order
          .filter((name) => byName.has(name))
          .map((name) => {
            const vital = byName.get(name);
            const rating = vital?.rating ? ratings[vital.rating] : null;

            return (
              <div key={name}>
                <FigureName name={`${name} p75`}>{explanations[name]}</FigureName>
                <dd className={rating?.tone}>
                  {formatVital(vital)} {rating && <small>{rating.words}</small>}
                </dd>
              </div>
            );
          })}
      </dl>
      {advanced && data.pages.length > 0 && (
        <section data-panel className="metric-panel wide" aria-labelledby="service-web-vitals-pages">
          <div className="metric-panel-head">
            <PanelName id="service-web-vitals-pages" name="Pages">
              The pages with the most page loads in the range, at most 50, each with its vitals at the 75th percentile.
              A page is its route, such as /vehicles/{"{id}"}, when the app sends url.template, else its path.
            </PanelName>
            <span>p75</span>
          </div>
          <table className="route-table">
            <thead>
              <tr>
                <th scope="col">Page</th>
                <th scope="col" className="number">
                  Loads
                </th>
                {order.map((name) => (
                  <th key={name} scope="col" className="number">
                    {name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.pages.map((page) => (
                <tr key={page.page}>
                  <th scope="row">{page.page}</th>
                  <td data-label="Loads" className="number">
                    {page.loads.toLocaleString("en-US")}
                  </td>
                  {order.map((name) => {
                    const vital = page.vitals.find((one) => one.name === name);

                    return (
                      <td
                        key={name}
                        data-label={name}
                        className={`number${vital?.rating ? ` ${ratings[vital.rating].tone}` : ""}`}
                      >
                        {formatVital(vital)}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </section>
  );
}
