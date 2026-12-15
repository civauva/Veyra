import { useShell } from "../../app/shellContext";
import { useRef } from "react";
import { Link, useParams, useSearchParams } from "react-router";

import { api } from "../../api/client";
import type { DatabaseQuery, MetricRange, PlanOperator, QueryPlan } from "../../api/types";
import { DataTable, TimeChart, type TableColumn, type TimeSeries } from "../../ui/instruments";
import { ScreenBar } from "../../ui/ScreenBar";
import { useHashPulse } from "../../ui/useHashPulse";
import { useViewMode } from "../../ui/ViewToggle";
import { formatSeconds } from "../metricFormat";
import { parentCrumbs, rangeOf, rangeWords, withRange } from "../metricRange";
import { RangePicker } from "../RangePicker";
import { useMetricData } from "../useMetricData";
import { PanelHead, TileName } from "./helpNames";
import { AdviceItem } from "./AdviceItem";
import { areaHref, statementHref } from "./leads";
import { programName, shortCount } from "./liveFormat";
import "../metrics.css";
import "./live.css";
import { SensitiveText } from "../../ui/HiddenValue";
import { useSensitiveShown } from "../../session/useSensitiveShown";
import { useAssistantPage } from "../../assistant";
import { queryAssistant } from "./QueryScreen.assistant";

/** The colours of a statement's plans, the latest first. */
const planColors = ["var(--warning-fg)", "var(--accent)", "var(--ok-fg)", "var(--metric-violet)", "var(--faint)"];

/** The tallest the page's charts grow on a tall window (ADR 0058, full page). */
const tallestChart = 320;

/**
 * One statement of a SQL Server (ADR 0020, area 4), opened from the Queries tab or wherever a statement is named. The
 * Simple view says what is wrong in words, how to fix it, and who runs it; the Advanced view adds every figure per run,
 * its plans with their operators and warnings, and the plan to download for SQL Server Management Studio. The plan
 * shown is in the address as `plan`, so a link opens the page on a plan and Back returns to the one before (ADR 0058).
 * Its bar leads back to the server's Queries tab and the Metrics overview (VEY-62).
 */
export function QueryScreen() {
  const { trailParents } = useShell();
  const { engine = "", server = "", hash = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const range = rangeOf(params);
  const [mode] = useViewMode();
  const advanced = mode === "advanced";
  const { data, notFound, error } = useMetricData(`query-${engine}-${server}-${hash}-${range}`, (signal) =>
    api.databaseQuery(engine, server, hash, range, signal),
  );
  // The trail leads back to the server's Queries, over the same range.
  const back = areaHref(engine, server, "queries", params);

  useAssistantPage(queryAssistant, data ?? null, null);

  return (
    <main className="metrics" data-view={mode}>
      <ScreenBar
        trail={[
          ...parentCrumbs(trailParents?.database, range, "Database servers", "metrics-databases"),
          { label: server, to: back },
          { label: "Statement" },
        ]}
        view
      >
        <RangePicker value={range} onChange={(next) => setParams(withRange(params, next), { replace: true })} />
      </ScreenBar>
      <div className="metrics-detail-head">
        <div>
          <h1>{data?.name ?? "Statement"}</h1>
          <ul className="metric-tags">
            {data?.database && <li>{data.database}</li>}
            <li className="mono">{hash}</li>
            {data && <li>{data.plans.length === 1 ? "1 plan" : `${data.plans.length} plans`}</li>}
          </ul>
        </div>
      </div>
      {error && (
        <p className="metrics-error" role="alert">
          {data ? `Could not refresh: ${error}.` : `The statement could not be loaded: ${error}`}
        </p>
      )}
      {notFound && <p className="metrics-empty">The statement did not run {rangeWords(range, "within")}.</p>}
      {data && (
        <Body
          query={data}
          range={range}
          advanced={advanced}
          engine={engine}
          server={server}
          planHash={params.get("plan")}
          current={params}
        />
      )}
    </main>
  );
}

/** Props for {@link Body}. */
interface BodyProps {
  /** The statement. */
  query: DatabaseQuery;
  /** The range the screen shows, for the page's words. */
  range: MetricRange;
  /** Whether the Advanced view is on. */
  advanced: boolean;
  /** The engine. */
  engine: string;
  /** The server. */
  server: string;
  /** The plan the address names, or null for the newest. */
  planHash: string | null;
  /** The address's query parameters, whose range the page's links keep. */
  current: URLSearchParams;
}

/** The statement's page below its title. */
function Body({ query, range, advanced, engine, server, planHash, current }: BodyProps) {
  // The address names the plan shown; one it does not know, or none, shows the newest.
  const plan = query.plans.find((one) => one.hash === planHash) ?? query.plans[0];
  const plansPart = useRef<HTMLElement>(null);

  // A moment of the chart opens its plan at #plans: the part scrolls into view and pulses.
  useHashPulse("plans", plansPart, advanced && plan !== undefined);

  const planHref = (hash: string) => statementHref(engine, server, query.queryHash, current, hash);
  const series = timeSeries(query, advanced);
  // The tuning advisor's advice holds the plan's findings too, the worst first (ADR 0044).
  const worst = query.advice[0];
  const totalCallers = query.callerSamples;
  // A plan holds the statement's text, so the server answers 404 for it when the person's teams hide SQL (ADR 0047).
  const mayDownloadPlan = useSensitiveShown().sqlText;

  return (
    <div className="live">
      {worst ? (
        <section className={`live-lead ${worst.severity}`} aria-label="What is wrong" data-assistant-part="state">
          <i aria-hidden="true" />
          <div>
            <h2>{worst.title}</h2>
            <p>{worst.why}</p>
          </div>
        </section>
      ) : (
        <section className="live-lead ok" aria-label="What is wrong" data-assistant-part="state">
          <i aria-hidden="true" />
          <div>
            <h2>Nothing wrong shows in this statement&apos;s plans or history.</h2>
            <p>
              It ran {shortCount(query.totals.executions)} times {rangeWords(range, "over")}, taking{" "}
              {formatSeconds(query.totals.perRunSeconds)} a run.
            </p>
          </div>
        </section>
      )}

      {advanced && (
        <section className="live-tiles" aria-label="Totals" data-assistant-part="totals">
          <Stat
            label="Runs"
            help={
              "How many times the statement ran over the range, from execution_count in " +
              "sys.dm_exec_query_stats, read every minute. Many cheap runs can cost more in all " +
              "than one slow run."
            }
            value={shortCount(query.totals.executions)}
          />
          <Stat
            label="Total time"
            help={
              "The elapsed time of all its runs together over the range. The statements with " +
              "the most total time are where tuning pays off most."
            }
            value={formatSeconds(query.totals.totalSeconds)}
          />
          <Stat
            label="Time per run"
            help={
              "The average elapsed time of one run over the range, waiting included. Much more " +
              "than CPU per run means it spends its time waiting: on locks, the disk, or " +
              "memory."
            }
            value={formatSeconds(query.totals.perRunSeconds)}
          />
          <Stat
            label="CPU per run"
            help={
              "The processor time of one run on average. Close to time per run means the " +
              "statement works rather than waits; reading less is what lowers it."
            }
            value={formatSeconds(query.totals.executions > 0 ? query.totals.cpuSeconds / query.totals.executions : 0)}
          />
          <Stat
            label="Reads per run"
            help={
              "The logical reads of one run on average: 8 KB pages read from memory or disk. " +
              "Far more pages than the rows it returns usually means a scan that an index would " +
              "avoid."
            }
            value={shortCount(
              query.totals.executions > 0 ? Math.round(query.totals.reads / query.totals.executions) : 0,
            )}
          />
          <Stat
            label="Plans"
            help={
              "How many plans SQL Server used for the statement over the range. More than one " +
              "can mean its speed depends on the values of the run that compiled the plan, " +
              "known as parameter sensitivity."
            }
            value={String(query.plans.length)}
          />
        </section>
      )}

      <section className="metric-panel" aria-labelledby="query-time" data-assistant-part="time">
        <PanelHead
          id="query-time"
          name="Time per run"
          help={
            "The average time of one run over the range, from sys.dm_exec_query_stats, read " +
            "every minute. The colour changes where SQL Server changed its plan, the usual " +
            "reason a statement suddenly gets slower; Advanced draws a line per plan."
          }
        >
          <span>{advanced ? "a line per plan" : "the colour changes where SQL Server changed its way"}</span>
        </PanelHead>
        <TimeChart
          title="Time per run"
          format={(value) => formatSeconds(value)}
          series={series}
          tallest={tallestChart}
          moment={(moment) => {
            // In Advanced a moment opens the plan that ran most then; Simple shows no plans, so there it shows values.
            const ran = query.points[moment.index]?.plan;

            return advanced && ran ? { href: `${planHref(ran)}#plans`, says: `Click to open plan ${ran}` } : null;
          }}
        />
      </section>

      {query.advice.length > 0 && (
        <section className="metric-panel" aria-labelledby="query-fix" data-assistant-part="fix">
          <PanelHead
            id="query-fix"
            name="How to fix it"
            help={
              "Veyra's tuning advisor read the statement's newest plan and its figures: lookups an index could " +
              "answer, scans of large tables, conditions that keep SQL Server from seeking, functions that run once " +
              "a row, costly sorts, missing statistics, and whether it waits more than it works. The worst first, " +
              "each with why and what to do. Index scripts widen an index the server has rather than add a near " +
              "copy. A DBA reviews a script before running it."
            }
          >
            <span>worst first</span>
          </PanelHead>
          <ol className="live-findings">
            {query.advice.map((advice) => (
              <AdviceItem key={`${advice.kind}-${advice.title}`} advice={advice} />
            ))}
          </ol>
        </section>
      )}

      {advanced && plan && (
        <section
          id="plans"
          ref={plansPart}
          className="metric-panel db-drill-target"
          aria-labelledby="query-plans"
          tabIndex={-1}
          data-assistant-part="plans"
        >
          <PanelHead
            id="query-plans"
            name="Plans"
            help={
              "Each plan SQL Server used, with its operators in plan order, indented under the operator they feed, " +
              "and each one's share of the estimated cost. Captured every 15 minutes for the 10 busiest statements. " +
              "Start with the costliest operator, above all a scan of a large table; the " +
              ".sqlplan opens in SQL Server Management Studio."
            }
          >
            {plan.captured && mayDownloadPlan && (
              <a
                className="live-link"
                href={`/api/v1/metrics/databases/${encodeURIComponent(engine)}/${encodeURIComponent(server)}/plans/${encodeURIComponent(plan.hash)}`}
                download={`${plan.hash}.sqlplan`}
              >
                .sqlplan ↓
              </a>
            )}
          </PanelHead>
          <nav className="live-filters" aria-label="Plans">
            {query.plans.map((one) => (
              <Link
                key={one.hash}
                className={`live-chip ${one.hash === plan.hash ? "on" : ""}`}
                aria-current={one.hash === plan.hash ? "true" : undefined}
                to={planHref(one.hash)}
              >
                {one.hash} · {formatSeconds(one.perRunSeconds)} a run · {shortCount(Math.round(one.readsPerRun))} reads
              </Link>
            ))}
          </nav>
          <Operators plan={plan} />
        </section>
      )}

      {/* A second chart and a history, so only Advanced shows it; Simple keeps the time per run (VEY-242). */}
      {query.history.length > 0 && (
        <section className="metric-panel advanced-only" aria-labelledby="query-history" data-assistant-part="history">
          <PanelHead
            id="query-history"
            name="History from Query Store"
            help={
              "The statement's time per run as Query Store kept it inside the database, over " +
              "restarts and after its plan left the cache, read every 15 minutes, with what it " +
              "waited on most. A step up in the line is the moment to look at."
            }
          >
            <span>kept by SQL Server over restarts</span>
          </PanelHead>
          <TimeChart
            title="Time per run, Query Store"
            format={(value) => formatSeconds(value)}
            tallest={tallestChart}
            series={[
              {
                name: "Time per run",
                color: "var(--accent)",
                latest: query.history.at(-1)?.perRunSeconds ?? null,
                points: query.history.map((interval) => ({ at: interval.start, value: interval.perRunSeconds })),
              },
            ]}
            // Query Store keeps intervals, not runs or plans by moment, so a moment stands for nothing more.
            moment={() => null}
          />
          {query.waits.length > 0 && (
            <ul className="live-plain">
              {query.waits.map((wait) => (
                <li key={wait.category}>
                  <span>Waited on {wait.category}</span>
                  <span className="live-time">{formatSeconds(wait.seconds)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <section className="metric-panel" aria-labelledby="query-callers" data-assistant-part="callers">
        <PanelHead
          id="query-callers"
          name="Who runs it"
          help={
            "The programs and machines seen running the statement, each by its share of the " +
            "Live tab's reads every 30 seconds that caught it. A statement that always " +
            "finishes within 30 seconds may not be caught at all."
          }
        >
          <span>from the live view</span>
        </PanelHead>
        {query.callers.length === 0 ? (
          <p className="metrics-empty">The live view did not see it run: it finishes within its 30 seconds.</p>
        ) : (
          <ul className="live-plain">
            {query.callers.map((caller) => (
              <li key={`${caller.program}-${caller.host}-${caller.login}`}>
                <span>
                  <b>{programName(caller.program)}</b>{" "}
                  <small className="faint">
                    {caller.host}
                    {advanced ? ` · ${caller.login}` : ""}
                  </small>
                </span>
                <span className="live-time">{Math.round((caller.samples / totalCallers) * 100)}%</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="metric-panel" aria-labelledby="query-text" data-assistant-part="statement">
        <PanelHead
          id="query-text"
          name="The statement"
          help={
            "The statement's text as SQL Server reports it, which the other figures on this " +
            "page measure. It can hold values from the application, so share it with care."
          }
        />
        <pre className="live-sql">
          <SensitiveText value={query.text} />
        </pre>
      </section>
    </div>
  );
}

/** Props for {@link Stat}. */
interface StatProps {
  /** What the number is. */
  label: string;
  /** What the number means, behind the question mark beside its name (VEY-60). */
  help: string;
  /** The number, formatted. */
  value: string;
}

/** One number of the statement's totals, with a question mark that explains it. */
function Stat({ label, help, value }: StatProps) {
  return (
    <div className="live-tile">
      <TileName name={label} help={help} className="live-tile-label" />
      <b>{value}</b>
    </div>
  );
}

/**
 * The plan's operators' columns. Plan order is the plan's tree, each operator indented under the one it feeds, so the
 * table keeps the server's order and draws the depth in the operator's cell; the share is a number, the costliest
 * marked, as a bar ranked largest first would lose the tree.
 */
const operatorColumns: TableColumn<PlanOperator>[] = [
  {
    key: "operator",
    title: "Operator",
    sortable: false,
    main: true,
    cell: (operator) => (
      <span className="query-operator" style={{ paddingInlineStart: `${operator.depth * 14}px` }}>
        <b>{operator.physical}</b>
        {operator.warned && <span className="live-pill wait">warning</span>}
      </span>
    ),
  },
  { key: "target", title: "Table and index", sortable: false, priority: 2, cell: (operator) => operator.target ?? "–" },
  {
    key: "rows",
    title: "Rows expected",
    sortable: false,
    align: "end",
    priority: 3,
    cell: (operator) => shortCount(operator.estimatedRows),
  },
  {
    key: "cost",
    title: "Cost",
    sortable: false,
    align: "end",
    cell: (operator) => (
      <span className={operator.costShare > 0.3 ? "query-cost-hot" : undefined}>
        {Math.round(operator.costShare * 100)}%
      </span>
    ),
  },
];

/** A plan's operators in plan order, each with its share of the cost. */
function Operators({ plan }: { plan: QueryPlan }) {
  if (!plan.captured) {
    return <p className="metrics-empty">Veyra has not captured this plan yet: it reads plans every 15 minutes.</p>;
  }

  // An operator has no ID; its place in plan order, found once, keys its row.
  const places = new Map(plan.operators.map((operator, index) => [operator, index]));

  return (
    <DataTable
      label="Operators in plan order"
      columns={operatorColumns}
      rows={plan.operators}
      rowKey={(operator) => String(places.get(operator))}
      // An operator has no page of its own; its row shows its values.
      row={() => null}
      sort={null}
    />
  );
}

/**
 * The time per run as the chart's series: one per plan, its value only where it ran most, the newest plan first.
 *
 * @param query - The statement.
 * @param advanced - Whether to name the plans by hash; Simple names them "Now" and "Before".
 * @returns The series.
 */
function timeSeries(query: DatabaseQuery, advanced: boolean): TimeSeries[] {
  return query.plans.slice(0, planColors.length).map((one, index) => {
    const points = query.points.map((point) => ({
      at: point.start,
      value: point.plan === one.hash ? point.perRunSeconds : null,
    }));

    return {
      name: advanced ? `Plan ${one.hash}` : index === 0 ? "Now" : "Before",
      color: planColors[index] ?? "var(--accent)",
      points,
      latest: points.findLast((point) => point.value !== null)?.value ?? null,
    };
  });
}
