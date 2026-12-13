import type { AlertDetails, AlertDisk } from "../api/types";
import { shortDate } from "../time/zone";
import { TimeChart, type LeadOf, type TimeMoment, type TimeSeries } from "../ui/instruments";
import { around, hostResources, stepStartingAt, withWindow } from "./alertLeads";
import { alertChanges, levelStory, openShade, thresholdGuides } from "./alertMarks";
import { formatDiskShare } from "./ruleWords";

/** Props for {@link DiskChart}. */
interface DiskChartProps {
  /** The alert, a disk-space or disk-filling one. */
  alert: AlertDetails;
  /** Its disk, with the week of use. */
  disk: AlertDisk;
  /** Whether it is drawn small, as on an Overview card (ADR 0081): the main chart only, at a fixed height. */
  compact?: boolean;
}

/** The forecast is drawn at most this far ahead; a disk full later is not soon. */
const forecastLimitDays = 30;

const dayMilliseconds = 86_400_000;

/**
 * The share of a disk in use over the week before the alert and since, on the shared time chart (ADR 0058), with,
 * while it fills, the forecast at the pace of the last day until it is full, dashed. Disk-space alerts show their
 * levels as tinted zones; both shade the time the alert was open and mark its changes. A measured moment and a
 * change open the host's resources at that time; the forecast stands for nothing more yet.
 */
export function DiskChart({ alert, disk, compact = false }: DiskChartProps) {
  const stepMs = Math.max(60, disk.bucketSeconds) * 1000;
  const days = disk.daysUntilFull !== null && disk.daysUntilFull <= forecastLimitDays ? disk.daysUntilFull : null;
  const lastAt = Date.parse(disk.points.at(-1)?.at ?? disk.to);
  const filling = alert.resolvedAt === null && disk.ratio !== null && days !== null;
  const fullAt = filling && days !== null ? Date.parse(disk.to) + days * dayMilliseconds : null;
  const ahead = forecastMoments(lastAt, fullAt, stepMs);
  const moments = [...disk.points.map((point) => point.at), ...ahead];
  const measured = disk.points.length;
  const window = { from: disk.from, to: new Date(Date.parse(moments.at(-1) ?? disk.to)).toISOString() };
  const host = hostResources(alert.block.name);

  const used: TimeSeries = {
    name: "in use",
    color: "var(--warning-fg)",
    filled: true,
    latest: disk.ratio,
    points: moments.map((at, index) => ({ at, value: index < measured ? (disk.points[index]?.ratio ?? null) : null })),
  };
  const series: TimeSeries[] = [used];

  if (fullAt !== null && disk.ratio !== null) {
    const start = disk.ratio;

    series.push({
      name: "forecast",
      color: "var(--warning-fg)",
      dashed: true,
      latest: 1,
      points: moments.map((at, index) => ({
        at,
        value: index < measured - 1 ? null : forecastAt(Date.parse(at), lastAt, fullAt, start),
      })),
    });
  }

  // Disk space alerts at shares in use: those levels are zones. Disk filling alerts at days left, not a share here.
  const spaceRule = alert.rule === "disk-space";
  const story = spaceRule ? levelStory(alert, used.points.slice(0, measured), formatDiskShare) : null;

  const lead: LeadOf<TimeMoment> = (moment) => {
    const point = moment.index < measured ? disk.points[moment.index] : undefined;

    return point && point.ratio !== null
      ? {
          href: withWindow(host, stepStartingAt(point.at, disk.bucketSeconds)),
          says: "Click for the host's resources then",
        }
      : null;
  };

  const changes = alertChanges(alert, window, (at) => ({
    href: withWindow(host, around(at, disk.bucketSeconds)),
    says: "Click for the host's resources then",
  }));

  if (fullAt !== null && ahead.length > 0) {
    changes.push({ at: new Date(fullAt).toISOString(), label: `full ${shortDate(fullAt)}` });
  }

  return (
    <div className="alert-instruments">
      {story && <p className="alert-chart-says">{story}</p>}
      <TimeChart
        title={`Disk ${disk.mountpoint} in use`}
        format={formatDiskShare}
        max={1}
        series={series}
        guides={spaceRule ? thresholdGuides(alert, formatDiskShare) : []}
        moment={lead}
        changes={changes}
        shade={openShade(alert, { from: disk.from, to: disk.to })}
        height={compact ? 140 : 210}
        tallest={compact ? 140 : 380}
      />
    </div>
  );
}

/** The moments after the last measured one, a step apart, up to half a day past the day the disk is full. */
function forecastMoments(lastAt: number, fullAt: number | null, stepMs: number): string[] {
  if (fullAt === null || !Number.isFinite(lastAt)) {
    return [];
  }

  const moments: string[] = [];

  for (let at = lastAt + stepMs; at <= fullAt + dayMilliseconds / 2; at += stepMs) {
    moments.push(new Date(at).toISOString());
  }

  return moments;
}

/** The forecast's share in use at a moment: from the share now, straight up to full on the day it is full. */
function forecastAt(at: number, lastAt: number, fullAt: number, start: number): number {
  if (at <= lastAt) {
    return start;
  }

  return Math.min(1, start + ((1 - start) * (at - lastAt)) / Math.max(1, fullAt - lastAt));
}
