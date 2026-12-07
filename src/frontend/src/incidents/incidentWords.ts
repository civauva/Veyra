import type { IncidentItem, IncidentMoment, IncidentNotice } from "../api/types";
import { formatClock } from "../logs/format";
import { mayReach } from "../session/access";
import { useSession } from "../session/useSession";
import type { IncidentAct } from "./useIncidents";

/*
 * The words and rules every look's incident screens share (ADR 0026).
 */

/** How an incident stands, in words. */
export function stateWords(incident: IncidentItem): string {
  if (incident.state === "resolved") {
    return "Resolved";
  }

  return incident.state === "acknowledged"
    ? `Acknowledged${incident.acknowledgedBy ? ` · ${incident.acknowledgedBy}` : ""}`
    : "Open";
}

/** What happened at a moment of an incident's own timeline, in words. */
export function momentWords(moment: IncidentMoment): string {
  switch (moment.kind) {
    case "opened":
      return "Alert opened";
    case "escalated":
      return "Alert got worse";
    case "eased":
      return "Alert eased";
    case "resolved":
      return "Alert resolved";
    case "acknowledged":
      return "Acknowledged";
    case "unacknowledged":
      return "Acknowledgement taken back";
  }
}

/**
 * Since when an incident is quiet and when it resolves (ADR 0064): every alert of it ended, and it resolves unless a
 * related alert opens first.
 *
 * @param incident - The incident.
 * @returns For example `Quiet since 10:42 · resolves at 10:47`, or null when it is not quiet.
 */
export function quietWords(incident: IncidentItem): string | null {
  if (incident.state === "resolved" || !incident.quietSince) {
    return null;
  }

  const resolves = incident.resolvesAt ? ` · resolves at ${formatClock(incident.resolvesAt)}` : "";

  return `Quiet since ${formatClock(incident.quietSince)}${resolves}`;
}

/**
 * The short mark of a quiet incident in a list of incidents (ADR 0064): that it is quiet, and when it resolves unless
 * a related alert opens first. The incident's own page says since when, with {@link quietWords}.
 *
 * @param incident - The incident.
 * @returns For example `Quiet · resolves at 10:47`, or null when it is not quiet.
 */
export function quietMarkWords(incident: IncidentItem): string | null {
  if (incident.state === "resolved" || !incident.quietSince) {
    return null;
  }

  return incident.resolvesAt ? `Quiet · resolves at ${formatClock(incident.resolvesAt)}` : "Quiet";
}

/**
 * What an incident message told a channel, as its row names it (ADR 0064).
 *
 * @param notice - The notice.
 * @returns For example `Opened message` or `Reminder`.
 */
export function noticeWords(notice: IncidentNotice): string {
  switch (notice) {
    case "Opened":
      return "Opened message";
    case "Worsened":
      return "Now Critical message";
    case "Reminder":
      return "Reminder";
    case "Acknowledged":
      return "Acknowledged message";
    case "Resolved":
      return "Resolved message";
  }
}

/**
 * The act a message's link asks the incident page to confirm, from the address's `act` (ADR 0064).
 *
 * @param value - The `act` of the address.
 * @returns The act, or null for none or one this page does not know.
 */
export function actOf(value: string | null): IncidentAct | null {
  return value === "acknowledge" || value === "ignore" ? value : null;
}

/** The affected blocks of an incident in one line: `orders-api · web-01`. */
export function blocksWords(incident: IncidentItem): string {
  return incident.blocks.map((block) => block.name.replace(/^[a-z.]+_server |^postgresql /, "")).join(" · ");
}

/**
 * Whether the signed-in person may acknowledge incidents: Editors and Admins, where their teams give Alerts Edit
 * (ADR 0008, ADR 0047).
 *
 * @returns True for an Editor or Admin.
 */
export function useMayAcknowledge(): boolean {
  const { state } = useSession();

  return state.status === "signedIn" && mayReach(state.session, "alerts", "edit");
}
