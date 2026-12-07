import { Link, useSearchParams } from "react-router";

import type { LineDiagnosis } from "../../../api/types";
import { formatClock } from "../../../logs/format";
import { areaHref } from "../../../metrics/database/leads";
import { rulePath } from "../../../alerts/rulePath";
import { FixSteps } from "../../../ui/FixSteps";
import { DeadlockGraph } from "./DeadlockGraph";
import { LinePartHead } from "./LinePartHead";

/**
 * The known errors that are a deadlock, whose fix leads to what a deadlock is: the Deadlocks rule's page, which says
 * what one means and how to stop them, for the server when Veyra found the deadlock and in general when it did not.
 */
const deadlockErrors = new Set(["sqlserver-deadlock-victim", "postgres-deadlock"]);

/** Props for {@link LineDiagnosisPart}. */
export interface LineDiagnosisPartProps {
  /** What the line's error means and how to fix it. */
  diagnosis: LineDiagnosis;
  /** The line's ID, for the parts' names. */
  id: number;
  /** Whether the view is Advanced, which adds the deadlock's picture and every step. */
  advanced: boolean;
}

/**
 * What a known error in an opened line means and how to fix it (ADR 0062), side by side as its mockup drew them.
 * Simple says why in one sentence and gives the first two steps; Advanced adds the deadlock the line lost, drawn as
 * its sessions and the resources they held and waited for, and every step. A deadlock opens on its server's Blocking
 * area, and a deadlock error leads to what a deadlock is.
 *
 * @param props - The diagnosis, the line's ID, and the view.
 */
export function LineDiagnosisPart({ diagnosis, id, advanced }: LineDiagnosisPartProps) {
  const [params] = useSearchParams();
  const deadlock = diagnosis.deadlock;
  const deadlocked = deadlock !== null || deadlockErrors.has(diagnosis.id);
  const steps = (advanced ? diagnosis.fix : diagnosis.fix.slice(0, 2)).map((text) => ({ text, script: null }));
  const happenedId = `ex-line-happened-${id}`;
  const fixId = `ex-line-fix-${id}`;

  return (
    <div className="ex-line-diagnosis">
      <section className="ex-line-happened" aria-labelledby={happenedId}>
        <LinePartHead id={happenedId} icon="activity" title="What happened">
          Veyra recognised this error from its message and says what it means. When a SQL Server Veyra watches recorded
          the deadlock, the picture shows the sessions, the locks each held, and the lock each waited for.
        </LinePartHead>
        <p className="ex-line-meaning">{diagnosis.meaning}</p>
        {advanced && deadlock && (
          <figure className="ex-line-graph advanced-only">
            <DeadlockGraph deadlock={deadlock.deadlock} label={deadlock.deadlock.summary} />
            <figcaption>
              Read from the deadlock Veyra&apos;s agent captured on {deadlock.server} at{" "}
              {formatClock(deadlock.deadlock.at)}.
            </figcaption>
          </figure>
        )}
      </section>
      <section className="ex-line-fix" aria-labelledby={fixId}>
        <LinePartHead id={fixId} icon="tool" title="How to fix it" />
        <FixSteps steps={steps} compact />
        {deadlocked && (
          <div className="ex-line-fix-links">
            {deadlock && (
              <Link
                className="cn-button"
                to={areaHref(deadlock.engine, deadlock.server, "blocking", params, { hash: "blocking-deadlocks-part" })}
              >
                Open the deadlock →
              </Link>
            )}
            <Link
              className="cn-button"
              to={rulePath(
                "db-deadlocks",
                deadlock ? { kind: "database", name: `${deadlock.engine} ${deadlock.server}` } : undefined,
              )}
            >
              What a deadlock is →
            </Link>
          </div>
        )}
      </section>
    </div>
  );
}
