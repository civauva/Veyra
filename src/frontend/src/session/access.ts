import type { AccessAreaName, AreaLevelName, Session } from "../api/types";

/** Every area a team may open, in the order the team editor and a person's access list them (ADR 0047). */
export const areaNames: readonly AccessAreaName[] = [
  "overview",
  "logs",
  "traces",
  "metrics",
  "databases",
  "jobs",
  "uptime",
  "alerts",
  "issues",
  "topology",
  "topology-maps",
  "data-flow",
  "integrations",
  "settings",
  "users",
  "audit-trail",
];

/**
 * The areas a team opens to view at most: only Admins change them, so nobody widens their own access, and only Admins
 * change the dependency map's catalog (ADR 0047). Topology maps are not among them: teams design their own (ADR 0078,
 * ADR 0079). The server answers 400 for edit there.
 */
export const viewOnlyAreas: ReadonlySet<AccessAreaName> = new Set<AccessAreaName>([
  "topology",
  "data-flow",
  "integrations",
  "settings",
  "users",
  "audit-trail",
]);

/** The parts of a session that decide what the person may open. */
export type AccessHolder = Pick<Session, "role" | "mayReadAudit" | "access" | "previewBy">;

/** The order of the levels, for comparing them. */
const rank: Record<AreaLevelName, number> = { none: 0, view: 1, edit: 2 };

/**
 * Whether an Admin is viewing Veyra as this person (ADR 0047): a read-only preview, where every change is refused.
 *
 * @param session - The signed-in person.
 * @returns True during a preview.
 */
export function isPreview(session: AccessHolder): boolean {
  return session.previewBy !== undefined && session.previewBy !== null;
}

/**
 * Whether a person is an Admin: from their access, or from their role when the server sends no access. Never during a
 * preview, which changes nothing, so the Admin-only controls stay hidden.
 *
 * @param session - The signed-in person.
 * @returns True for an Admin.
 */
export function isAdmin(session: AccessHolder): boolean {
  if (isPreview(session)) {
    return false;
  }

  return session.access ? session.access.isAdmin : session.role === "Admin";
}

/**
 * How far a person may go in an area. The server's access decides when it sends one (ADR 0047); a server older than
 * teams sends none, and then the role decides as before: Admins everything, Editors edit and Viewers read the
 * monitoring areas, the audit trail for the people let read it, and the rest for Admins alone. During a preview it is
 * view at most.
 *
 * @param session - The signed-in person.
 * @param area - The area.
 * @returns Their level.
 */
export function areaLevel(session: AccessHolder, area: AccessAreaName): AreaLevelName {
  const level = ownLevel(session, area);

  // A preview only reads: whatever the person may change, the server refuses it while an Admin views as them.
  return isPreview(session) && level === "edit" ? "view" : level;
}

/** The level a person's access or role gives, before a preview caps it. */
function ownLevel(session: AccessHolder, area: AccessAreaName): AreaLevelName {
  if (session.access) {
    return session.access.isAdmin ? "edit" : (session.access.areas[area] ?? "none");
  }

  if (session.role === "Admin") {
    return "edit";
  }

  switch (area) {
    case "integrations":
    case "settings":
    case "users":
      return "none";
    case "audit-trail":
      return session.mayReadAudit ? "view" : "none";
    case "topology":
    case "topology-maps":
    case "data-flow":
      return "view";
    default:
      return session.role === "Editor" ? "edit" : "view";
  }
}

/**
 * Whether a person reaches at least a level in an area.
 *
 * @param session - The signed-in person.
 * @param area - The area.
 * @param level - The level needed; view when left out.
 * @returns True when their level is that or higher.
 */
export function mayReach(session: AccessHolder, area: AccessAreaName, level: AreaLevelName = "view"): boolean {
  return rank[areaLevel(session, area)] >= rank[level];
}

/**
 * Whether every team keeps a person to the Simple view (ADR 0047). Never without access from the server.
 *
 * @param session - The signed-in person.
 * @returns True when the toggle is hidden and the view is Simple.
 */
export function isSimpleOnly(session: AccessHolder): boolean {
  return session.access?.simpleOnly === true && !session.access.isAdmin;
}

/** Which sensitive kinds a person sees (ADR 0047). */
export interface SensitiveShown {
  /** Whether they see SQL statement text. */
  sqlText: boolean;
  /** Whether they see log message bodies, and so may search their text. */
  logBodies: boolean;
  /** Whether they see request details, the attributes of logs and spans, and so may filter by them. */
  requestDetails: boolean;
}

/**
 * Which sensitive kinds a person sees: what their access says, or every kind from a server older than teams. The
 * server hides the rest whatever the app does; the screens only stop offering what would be refused.
 *
 * @param session - The signed-in person.
 * @returns The kinds they see.
 */
export function sensitiveShown(session: AccessHolder): SensitiveShown {
  const access = session.access;

  if (!access || access.isAdmin) {
    return { sqlText: true, logBodies: true, requestDetails: true };
  }

  return {
    sqlText: access.showSqlText,
    logBodies: access.showLogBodies,
    requestDetails: access.showRequestDetails,
  };
}
