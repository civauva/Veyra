import type { JobListItem } from "../api/types";
import { BlockStatus } from "../metrics/BlockStatus";
import { useOpenAlerts } from "../metrics/database/useOpenAlerts";
import { jobRules } from "./jobAreas";

/** Props for {@link JobAlerts}. */
interface JobAlertsProps {
  /** The job whose open alerts are shown. */
  job: JobListItem;
}

/**
 * What needs the person about a job, first on its Now (ADR 0058): the worst of its open alerts in one sentence, with
 * a link to the alert, such as the failed-job rule's (ADR 0059). A job's alerts are its service's or database server's
 * with the job's name as their part, of the job rules only, which the server filters by, so the page agrees with the
 * strip of areas and the Inventory. Without an open alert it says nothing: the row's
 * line says whether anything needs the person.
 *
 * @param props - The job.
 */
export function JobAlerts({ job }: JobAlertsProps) {
  const { alerts } = useOpenAlerts(job.block.kind, job.block.name, {
    part: job.name,
    environment: job.environment,
    rules: jobRules,
  });

  if (!alerts || alerts.length === 0) {
    return null;
  }

  return <BlockStatus kind={job.block.kind} name={job.block.name} label={job.name} part={job.name} alerts={alerts} />;
}
