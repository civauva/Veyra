import type {
  AccessAreaName,
  AreaLevelName,
  SensitiveKind,
  Team,
  TeamRequest,
  TopologySystem,
  UserSummary,
} from "../api/types";
import { areaNames, viewOnlyAreas } from "../session/access";
import type { AccessIconName } from "./AccessIcon";

/** Each area's name on screen, as the approved mockups write it (VEY-134). */
export const areaLabels: Record<AccessAreaName, string> = {
  overview: "Overview",
  logs: "Logs",
  traces: "Traces",
  metrics: "Metrics",
  databases: "Databases",
  jobs: "Jobs",
  uptime: "Uptime",
  alerts: "Alerts & incidents",
  issues: "Issues",
  topology: "Dependency map",
  "topology-maps": "Topology maps",
  "data-flow": "Data flow",
  integrations: "Integrations",
  settings: "Settings",
  users: "Users",
  "audit-trail": "Audit trail",
};

/** Each level's name on screen. */
export const levelLabels: Record<AreaLevelName, string> = { none: "None", view: "View", edit: "Edit" };

/** The three sensitive kinds, each with its team switch, name, picture, and what it covers. */
export const sensitiveKinds: {
  kind: SensitiveKind;
  key: "showSqlText" | "showLogBodies" | "showRequestDetails";
  label: string;
  short: string;
  icon: AccessIconName;
  what: string;
}[] = [
  {
    kind: "sql-text",
    key: "showSqlText",
    label: "SQL statement text",
    short: "SQL text",
    icon: "sql",
    what: "Query text in Databases, Traces and Jobs.",
  },
  {
    kind: "log-bodies",
    key: "showLogBodies",
    label: "Log message bodies",
    short: "log bodies",
    icon: "body",
    what: "The message of each log line.",
  },
  {
    kind: "request-details",
    key: "showRequestDetails",
    label: "Request details",
    short: "request details",
    icon: "tag",
    what: "Headers and attributes of logs and spans, hidden as 'hidden for your teams'.",
  },
];

/** A block kind's name on screen. */
const kindLabels: Record<string, string> = {
  service: "service",
  database: "database",
  external: "external",
  host: "host",
  container: "container",
  agent: "agent",
};

/** What a scope entry is, for its chip: a system, or one block of a kind. */
export interface BlockParts {
  /** `system` for a system, otherwise the block's kind. */
  kind: string;
  /** The block's environment; empty for a system. */
  environment: string;
  /** The block's name, or the system's ID. */
  name: string;
}

/**
 * Splits a scope entry: `system:<id>`, or `kind:environment:name`, where the name may hold colons itself.
 *
 * @param block - The entry.
 * @returns Its parts.
 */
export function blockParts(block: string): BlockParts {
  if (block.startsWith("system:")) {
    return { kind: "system", environment: "", name: block.slice("system:".length) };
  }

  const [kind = "", environment = "", ...rest] = block.split(":");

  return { kind, environment, name: rest.join(":") };
}

/**
 * A scope entry in words: a system by its catalog name, a block as "name · kind".
 *
 * @param block - The entry.
 * @param systems - The topology catalog's systems, for their names; a system it does not know keeps its ID.
 * @returns The words.
 */
export function blockLabel(block: string, systems: TopologySystem[]): string {
  const parts = blockParts(block);

  if (parts.kind === "system") {
    return `${systems.find((system) => system.id === parts.name)?.name ?? parts.name} system`;
  }

  return `${parts.name} · ${kindLabels[parts.kind] ?? parts.kind}`;
}

/**
 * The picture of a scope entry.
 *
 * @param block - The entry.
 * @returns A system's, a database's, a host's, or a service's picture.
 */
export function blockIcon(block: string): AccessIconName {
  const { kind } = blockParts(block);

  return kind === "system"
    ? "system"
    : kind === "database"
      ? "databases"
      : kind === "host" || kind === "container"
        ? "host"
        : "service";
}

/**
 * How many areas a team or person opens, and how many of them to edit.
 *
 * @param areas - The level per area.
 * @returns The counts.
 */
export function areaCounts(areas: Partial<Record<AccessAreaName, AreaLevelName>>): { open: number; edit: number } {
  const levels = areaNames.map((area) => areas[area] ?? "none");

  return {
    open: levels.filter((level) => level !== "none").length,
    edit: levels.filter((level) => level === "edit").length,
  };
}

/**
 * A team's areas in a few words, as the Teams list writes them: "7 areas", then "2 can edit" or "view only".
 *
 * @param team - The team.
 * @returns The two lines.
 */
export function areaSummary(team: Pick<Team, "areas" | "builtIn">): { head: string; tail: string } {
  const { open, edit } = areaCounts(team.areas);

  return {
    head: `${open} ${open === 1 ? "area" : "areas"}`,
    tail: team.builtIn
      ? "as role allows"
      : edit === 0
        ? open === 0
          ? "sees nothing"
          : "view only"
        : `${edit} can edit`,
  };
}

/**
 * A team as the editor sends it: everything but its ID, members, and whether it is built in.
 *
 * @param team - The team.
 * @returns The request.
 */
export function requestOf(team: Team): TeamRequest {
  return {
    name: team.name,
    description: team.description,
    areas: Object.fromEntries(areaNames.map((area) => [area, team.areas[area] ?? "none"])) as Partial<
      Record<AccessAreaName, AreaLevelName>
    >,
    simpleOnly: team.simpleOnly,
    showSqlText: team.showSqlText,
    showLogBodies: team.showLogBodies,
    showRequestDetails: team.showRequestDetails,
    environments: team.environments,
    blocks: team.blocks,
    singleSignOnGroup: team.singleSignOnGroup,
  };
}

/**
 * A new team as the editor starts it: no areas, every environment and block, and every sensitive kind shown, so it
 * hides nothing until an Admin narrows its scope or turns a sensitive kind off.
 */
export const blankTeam: Team = {
  id: "new",
  name: "",
  description: null,
  builtIn: false,
  areas: {},
  simpleOnly: false,
  showSqlText: true,
  showLogBodies: true,
  showRequestDetails: true,
  environments: null,
  blocks: null,
  singleSignOnGroup: null,
  members: [],
};

/** Whether two lists hold the same entries, in any order; null is every one and equals only null. */
function sameList(left: string[] | null, right: string[] | null): boolean {
  if (left === null || right === null) {
    return left === right;
  }

  return left.length === right.length && left.every((item) => right.includes(item));
}

/**
 * What changed between a team as saved and as edited, one short line each, as the unsaved-changes bar lists them.
 *
 * @param before - The team as saved.
 * @param after - The team as edited.
 * @param people - Everyone, for the names of members added or removed.
 * @returns The lines, in the editor's order.
 */
export function teamChanges(before: Team, after: Team, people: UserSummary[]): string[] {
  const nameOf = (id: string) => people.find((person) => person.id === id)?.displayName.split(/\s+/)[0] ?? id;
  const lines: string[] = [];

  if (after.name.trim() !== before.name) {
    lines.push("Name");
  }

  if ((after.description ?? "").trim() !== (before.description ?? "")) {
    lines.push("Description");
  }

  for (const member of after.members) {
    if (!before.members.some((one) => one.userId === member.userId)) {
      lines.push(`${nameOf(member.userId)} added`);
    }
  }

  for (const member of before.members) {
    if (!after.members.some((one) => one.userId === member.userId)) {
      lines.push(`${nameOf(member.userId)} removed`);
    }
  }

  if ((after.singleSignOnGroup ?? "") !== (before.singleSignOnGroup ?? "")) {
    lines.push(after.singleSignOnGroup ? `Group ${after.singleSignOnGroup}` : "No single sign-on group");
  }

  if (!sameList(before.environments, after.environments)) {
    lines.push("Environments");
  }

  if (!sameList(before.blocks, after.blocks)) {
    lines.push("Blocks");
  }

  for (const area of areaNames) {
    const level = after.areas[area] ?? "none";

    if (level !== (before.areas[area] ?? "none")) {
      lines.push(`${areaLabels[area]}: ${levelLabels[level]}`);
    }
  }

  for (const sensitive of sensitiveKinds) {
    if (after[sensitive.key] !== before[sensitive.key]) {
      lines.push(`${sensitive.short} ${after[sensitive.key] ? "on" : "off"}`);
    }
  }

  if (after.simpleOnly !== before.simpleOnly) {
    lines.push(after.simpleOnly ? "Simple view only" : "Advanced allowed");
  }

  return lines;
}

/**
 * Whether an area is one only Admins change, which a team opens to view at most.
 *
 * @param area - The area.
 * @returns True for Topology, Data flow, Integrations, Settings, Users, and Audit trail.
 */
export function isViewOnly(area: AccessAreaName): boolean {
  return viewOnlyAreas.has(area);
}

/**
 * The teams a person is in, by the teams' member lists.
 *
 * @param userId - The person.
 * @param teams - Every team.
 * @returns Their teams, in the list's order.
 */
export function teamsOf(userId: string, teams: Team[]): Team[] {
  return teams.filter((team) => team.members.some((member) => member.userId === userId));
}

/**
 * A person's first name, for sentences about them.
 *
 * @param name - Their name.
 * @returns The first word.
 */
export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? name;
}
