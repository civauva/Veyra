import { Link } from "react-router";

import { api } from "../../api/client";
import type { MetricRange } from "../../api/types";
import { formatSpan } from "../metricFormat";
import { rangeSearch, rangeWords } from "../metricRange";
import { useMetricData } from "../useMetricData";
import { AdviceItem } from "./AdviceItem";
import { PanelHead } from "./helpNames";
import { statementHref } from "./leads";
import { BusyBox } from "../../ui/BusyBox";

/** Props for {@link TuningPanel}. */
export interface TuningPanelProps {
  /** The engine, such as `microsoft.sql_server`. */
  engine: string;
  /** The server. */
  server: string;
  /** The range the tab shows. */
  range: MetricRange;
  /** Advanced lists up to 20 fixes; Simple the first five. */
  advanced: boolean;
}

/**
 * What to do first on a SQL Server (ADR 0044): the tuning advisor's fixes for its busiest statements, merged, the
 * worst and most helpful first, each with the statements it helps. The server merges and cuts the list.
 *
 * @returns The panel; a short note while reading or when nothing needs a fix.
 */
export function TuningPanel({ engine, server, range, advanced }: TuningPanelProps) {
  const { data, error } = useMetricData(
    `tuning-${engine}-${server}-${range}`,
    (signal) => api.databaseTuning(engine, server, range, !advanced, signal),
    { choices: String(advanced) },
  );
  // The panel is given its range; a statement's page opens over the same one.
  const current = new URLSearchParams(rangeSearch(range));

  return (
    <section className="metric-panel" aria-labelledby="queries-tuning">
      <PanelHead
        id="queries-tuning"
        name="What to do first"
        help={
          "Veyra's tuning advisor read the plans and figures of the server's 30 busiest statements over the range and " +
          "lists the fixes that help most first: an index that answers several statements, a condition that keeps " +
          "SQL Server from seeking, a function that runs once a row. Index advice is merged per table and checked " +
          "against the indexes the server has, so it widens an index rather than adding a near copy. Each script is " +
          "for a DBA to review before running it."
        }
      >
        <span>{rangeWords(range, "over")}</span>
      </PanelHead>
      {!data ? (
        error ? (
          <p className="metrics-error" role="alert">
            The advice could not be loaded: {error}
          </p>
        ) : (
          <BusyBox
            variant="inline"
            message="Reading the busiest statements' plans…"
            detail="Veyra reads each plan from the server, so this can take a few seconds."
          />
        )
      ) : data.items.length === 0 ? (
        <p className="metrics-empty">
          Nothing to fix in the {data.statementsRead} busiest statements {rangeWords(range, "over")}.
        </p>
      ) : (
        <ol className="live-findings" aria-label="Fixes, the most helpful first">
          {data.items.map((item) => (
            <AdviceItem
              key={`${item.advice.kind}-${item.advice.title}`}
              advice={{ ...item.advice, share: item.share }}
              shareOf={`of the server's statement time, ${formatSpan(item.seconds)} ${rangeWords(range, "over")}`}
            >
              <ul className="advice-statements" aria-label="Statements it helps">
                {item.statements.map((statement) => (
                  <li key={statement.queryHash}>
                    <Link className="live-link" to={statementHref(engine, server, statement.queryHash, current)}>
                      {statement.name} ›
                    </Link>
                  </li>
                ))}
              </ul>
            </AdviceItem>
          ))}
        </ol>
      )}
    </section>
  );
}
