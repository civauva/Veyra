import type { AlertRule } from "../api/types";
import type { AreaChoice } from "../things/ThingParts";

/**
 * A job's areas (ADR 0058), in their own order, as the server ranks them; what needs the person is on Now. Runs is a
 * history, so only Advanced offers it (VEY-242); a dot on Now still opens its run there.
 */
export const jobAreas: AreaChoice[] = [
  { id: "now", label: "Now" },
  { id: "runs", label: "Runs", advanced: true },
];

/**
 * The rules whose alerts belong to a job, as the server's thing areas count them (ADR 0059): a traced job's failure,
 * and a SQL Server Agent job's failure, overrun, and lateness. Another rule's part that reads like a job's name, such
 * as a route, is not the job's.
 */
export const jobRules: AlertRule[] = ["job-failed", "db-agent-job", "db-job-overrun", "db-job-late"];
