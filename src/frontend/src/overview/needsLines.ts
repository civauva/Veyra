import type { HomeAlert } from "../api/types";
import { incidentPath } from "../incidents/incidentShape";
import { readThingId, thingAddress } from "../things/thingId";

/*
 * The lines of Needs attention (ADR 0058): the alerts of one open incident become one line that opens the incident, and
 * every other alert is a line that opens the thing it is about, never a list.
 */

/** One line of Needs attention. */
export type NeedsLine =
  | { kind: "alert"; alert: HomeAlert }
  | {
      kind: "incident";
      /** The incident's ID. */
      id: string;
      /** Its open alerts, worst first, as the shell orders them. */
      alerts: HomeAlert[];
    };

/**
 * The lines, in the alerts' order: an incident takes the place of its worst alert.
 *
 * @param alerts - The open alerts, worst first.
 * @param incidents - Whether the person may open incidents; without, each alert keeps its own line.
 * @returns The lines.
 */
export function needsLines(alerts: HomeAlert[], incidents: boolean): NeedsLine[] {
  const sizes = new Map<string, number>();

  for (const alert of alerts) {
    if (alert.incidentId) {
      sizes.set(alert.incidentId, (sizes.get(alert.incidentId) ?? 0) + 1);
    }
  }

  const placed = new Set<string>();
  const lines: NeedsLine[] = [];

  for (const alert of alerts) {
    const id = alert.incidentId;

    // An incident of one alert reads best as that alert, on the thing it is about.
    if (!incidents || !id || (sizes.get(id) ?? 0) < 2) {
      lines.push({ kind: "alert", alert });
      continue;
    }

    if (!placed.has(id)) {
      placed.add(id);
      lines.push({ kind: "incident", id, alerts: alerts.filter((one) => one.incidentId === id) });
    }
  }

  return lines;
}

/**
 * Where an alert's line leads: the page of the thing it is about, in its environment, or the alert when the thing is
 * not known.
 *
 * @param alert - The alert.
 * @returns For example `/services/orders-api?environment=production`.
 */
export function alertTarget(alert: HomeAlert): string {
  const thing = alert.thing ? readThingId(alert.thing) : null;

  return thing ? thingAddress(thing) : `/alerts/${encodeURIComponent(alert.id)}`;
}

/**
 * Where a line leads.
 *
 * @param line - The line.
 * @returns The incident, or the thing an alert is about.
 */
export function lineTarget(line: NeedsLine): string {
  return line.kind === "incident" ? incidentPath(line.id) : alertTarget(line.alert);
}
