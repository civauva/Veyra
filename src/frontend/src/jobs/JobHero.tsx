import { Link } from "react-router";

import type { JobListItem, ThingSummary } from "../api/types";
import { formatClockTime } from "../metrics/metricFormat";
import type { HeroAction, HeroState } from "../things/ThingHero";
import { ThingHero } from "../things/ThingHero";
import { ThingLine } from "../things/ThingParts";
import { blockPath, blockWords, durationWords, sourceWords } from "./jobWords";

/** Props for {@link JobHero}. */
interface JobHeroProps {
  /** The job. */
  job: JobListItem;
  /** Its id in the address. */
  id: string;
  /** Its summary, for the line; null until read. */
  summary: ThingSummary | null;
  /** Where one of its areas is. */
  pathOf: (area: string) => string;
  /** Its logs over the page's window, in Explore; null when it has none, as a SQL Agent job. */
  logs: string | null;
}

/**
 * A job's header (VEY-192), the one every kind wears: its picture lit by its last run, its name with the run's pill,
 * the line, where its runs come from, what it runs on, when it last ran and how long it usually takes, and its actions:
 * the thing it runs on, and its logs as the main one.
 */
export function JobHero({ job, id, summary, pathOf, logs }: JobHeroProps) {
  const block = blockPath(job.block);
  const failed = job.lastRun?.status === "failed";
  const state: HeroState | null = job.running
    ? { tone: "run", words: "Running" }
    : job.lastRun
      ? { tone: failed ? "bad" : "ok", words: `Last run ${failed ? "failed" : "succeeded"}` }
      : null;
  const actions: HeroAction[] = [
    ...(block
      ? [
          {
            label: job.block.kind === "service" ? "Open the service" : "Open the server's jobs",
            icon: job.block.kind === "service" ? ("layers" as const) : ("server" as const),
            to: block,
          },
        ]
      : []),
    ...(logs ? [{ label: "Open in Logs", icon: "logs" as const, to: logs, primary: true }] : []),
  ];

  return (
    <ThingHero
      kind="job"
      name={job.name}
      state={state}
      pin={`job:${job.environment ?? ""}:${id}`}
      line={summary && <ThingLine summary={summary} pathOf={pathOf} failing={failed} />}
      facts={[
        { icon: "play", text: sourceWords(job.source) },
        {
          icon: "server",
          text: <>on {block ? <Link to={block}>{blockWords(job.block)}</Link> : blockWords(job.block)}</>,
        },
        { icon: "calendar", text: job.lastRun ? `Last run ${formatClockTime(job.lastRun.startedAt)}` : null },
        { icon: "clock", text: job.usualSeconds === null ? null : `Usually ${durationWords(job.usualSeconds)}` },
        { icon: "globe", text: job.environment, advanced: true },
      ]}
      actions={actions}
    />
  );
}
