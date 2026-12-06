import type { ChartLine } from "../api/types";
import type { TimeSeries } from "../ui/instruments";

/*
 * Where the marks of a host's and a container's instruments lead (ADR 0058, "Drilling in"): each moment to what
 * happened then, each disk to its rule, each program to its own lines.
 */

/**
 * A name as the log query language reads it (ADR 0024): as it is when it holds only letters, digits, dots, dashes,
 * and underscores, and quoted otherwise.
 *
 * @param name - The name.
 * @returns The term's value.
 */
export function queryWord(name: string): string {
  return /^[\w.-]+$/.test(name) ? name : `"${name.replace(/"/g, '\\"')}"`;
}

/**
 * Explore's logs over a window, with the host as its query, for a moment of a host's chart (ADR 0058).
 *
 * @param host - The host.
 * @param from - The window's start, as an ISO instant.
 * @param to - Its end.
 * @returns The address.
 */
export function hostLogsPath(host: string, from: string, to: string): string {
  return `/explore/logs?${new URLSearchParams({ q: `host:${queryWord(host)}`, from, to }).toString()}`;
}

/**
 * Explore's logs for a container's lines, which it sends under its name as the service; over a window when one is
 * given, as for a moment of its chart.
 *
 * @param name - The container.
 * @param window - The window, or left out for the explorer's own range.
 * @returns The address.
 */
export function containerLogsPath(name: string, window?: { from: string; to: string }): string {
  const params = new URLSearchParams({ q: `service:${queryWord(name)}` });

  if (window) {
    params.set("from", window.from);
    params.set("to", window.to);
  }

  return `/explore/logs?${params.toString()}`;
}

/**
 * A host's area over a window, as the programs that ran during a moment of its CPU chart.
 *
 * @param host - The host.
 * @param area - The area.
 * @param from - The window's start, as an ISO instant.
 * @param to - Its end.
 * @returns The address.
 */
export function hostAreaAt(host: string, area: string, from: string, to: string): string {
  return `/hosts/${encodeURIComponent(host)}/${area}?${new URLSearchParams({ from, to }).toString()}`;
}

/** How a metric read's line is drawn on a time chart. */
export interface LineLook {
  /** Its colour, a CSS value. */
  color: string;
  /** Its name in the legend; the line's label when left out. */
  name?: string;
  /** Drawn dashed. */
  dashed?: boolean;
  /** Filled below. */
  filled?: boolean;
}

/**
 * A metric read's line as a time chart's series.
 *
 * @param line - The line.
 * @param look - How it is drawn.
 * @returns The series.
 */
export function seriesOf(line: ChartLine, look: LineLook): TimeSeries {
  return {
    name: look.name ?? line.label,
    color: look.color,
    points: line.points,
    latest: line.latest,
    dashed: look.dashed,
    filled: look.filled,
  };
}

/**
 * The lines of a read picked by label, each drawn its own way, leaving out any the read lacks.
 *
 * @param lines - The read's lines.
 * @param picks - The labels to draw, in order, each with its look.
 * @returns The series.
 */
export function seriesPicked(lines: ChartLine[], picks: [string, LineLook][]): TimeSeries[] {
  return picks.flatMap(([label, look]) => {
    const found = lines.find((one) => one.label === label);

    return found ? [seriesOf(found, { name: label, ...look })] : [];
  });
}
