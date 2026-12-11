import type {
  AccessAreaName,
  AccessSummary,
  AreaLevelName,
  Role,
  Session,
  SensitiveKind,
  Team,
  UserAccess,
} from "../api/types";
import { areaNames } from "../session/access";

/*
 * Teams and access for tests and the e2e run (VEY-134, ADR 0047), with the people of testUsers.ts: Everyone (today's
 * access) with the Admins and Lena, Payments following a single sign-on group, DBA, and Support kept to the Simple
 * view. Mei is in no team, so she sees nothing yet.
 */

/** The ID of Everyone (today's access), as the server gives it. */
export const everyoneId = "00000000-0000-0000-0000-000000000001";

/** The monitoring areas at one level. */
function monitoring(level: AreaLevelName): Partial<Record<AccessAreaName, AreaLevelName>> {
  return {
    overview: level,
    logs: level,
    traces: level,
    metrics: level,
    databases: level,
    jobs: level,
    uptime: level,
    alerts: level,
    issues: level,
  };
}

/** The built-in team every person was put in when teams arrived: what everyone had before. */
export const everyoneTeam: Team = {
  id: everyoneId,
  name: "Everyone (today's access)",
  description: "Access as before",
  builtIn: true,
  areas: { ...monitoring("edit"), topology: "view", "topology-maps": "view", "data-flow": "view" },
  simpleOnly: false,
  showSqlText: true,
  showLogBodies: true,
  showRequestDetails: true,
  environments: null,
  blocks: null,
  singleSignOnGroup: null,
  members: [
    { userId: "dana", fromGroup: false },
    { userId: "priya", fromGroup: false },
    { userId: "lena", fromGroup: false },
  ],
};

/** The payments team of the approved mockups: production, two systems' worth of blocks, a single sign-on group. */
export const paymentsTeam: Team = {
  id: "team-payments",
  name: "Payments",
  description: "Payments and billing on-call",
  builtIn: false,
  areas: { ...monitoring("view"), alerts: "edit", topology: "view", "topology-maps": "view" },
  simpleOnly: false,
  showSqlText: false,
  showLogBodies: true,
  showRequestDetails: false,
  environments: ["production"],
  blocks: ["system:sys-2", "host:production:sql-01"],
  singleSignOnGroup: "sg-veyra-payments",
  members: [
    { userId: "marco", fromGroup: true },
    { userId: "tom", fromGroup: true },
  ],
};

/** The database administrators: Databases and Jobs to edit, SQL text shown. */
export const dbaTeam: Team = {
  id: "team-dba",
  name: "DBA",
  description: "Databases and SQL Agent jobs",
  builtIn: false,
  areas: { overview: "view", logs: "view", metrics: "view", databases: "edit", jobs: "edit", alerts: "edit" },
  simpleOnly: false,
  showSqlText: true,
  showLogBodies: false,
  showRequestDetails: false,
  environments: ["production"],
  blocks: ["database:production:orders-db", "database:production:catalog-db", "host:production:sql-01"],
  singleSignOnGroup: "sg-veyra-dba",
  members: [{ userId: "marco", fromGroup: true }],
};

/** First-line support: a few areas to read, kept to the Simple view, added by hand. */
export const supportTeam: Team = {
  id: "team-support",
  name: "Support",
  description: "First-line customer support",
  builtIn: false,
  areas: { overview: "view", logs: "view", alerts: "view", issues: "view" },
  simpleOnly: true,
  showSqlText: false,
  showLogBodies: true,
  showRequestDetails: false,
  environments: ["production"],
  blocks: ["system:sys-1"],
  singleSignOnGroup: null,
  members: [{ userId: "ana", fromGroup: false }],
};

/** Every team, Everyone first and then by name, as the server lists them. */
export const teams: Team[] = [everyoneTeam, dbaTeam, paymentsTeam, supportTeam];

/** The order of the levels. */
const rank: Record<AreaLevelName, number> = { none: 0, view: 1, edit: 2 };

/** The sensitive kinds and the team switch of each. */
const sensitive: [SensitiveKind, "showSqlText" | "showLogBodies" | "showRequestDetails"][] = [
  ["sql-text", "showSqlText"],
  ["log-bodies", "showLogBodies"],
  ["request-details", "showRequestDetails"],
];

/**
 * A person's effective access as the server works it out (ADR 0047), for tests and the e2e mock: the highest level any
 * team gives, capped by the role, everything for an Admin, sensitive kinds any team shows, and the scope together.
 *
 * @param userId - The person.
 * @param role - Their role.
 * @param all - Every team.
 * @returns Their access and where each part comes from.
 */
export function accessOf(userId: string, role: Role, all: Team[] = teams): UserAccess {
  const mine = all.filter((team) => team.members.some((member) => member.userId === userId));
  const admin = role === "Admin";
  const cap: AreaLevelName = role === "Viewer" ? "view" : "edit";
  const areas: Partial<Record<AccessAreaName, AreaLevelName>> = {};
  const areaFrom: Partial<Record<AccessAreaName, string[]>> = {};

  for (const area of areaNames) {
    if (admin) {
      areas[area] = "edit";
      areaFrom[area] = [];
      continue;
    }

    const best = mine.reduce<AreaLevelName>((top, team) => {
      const level = team.areas[area] ?? "none";

      return rank[level] > rank[top] ? level : top;
    }, "none");
    const level = rank[best] > rank[cap] ? cap : best;

    if (level !== "none") {
      areas[area] = level;
      areaFrom[area] = mine.filter((team) => rank[team.areas[area] ?? "none"] >= rank[level]).map((team) => team.name);
    }
  }

  const sensitiveFrom = Object.fromEntries(
    sensitive.map(([kind, key]) => [kind, mine.filter((team) => team[key]).map((team) => team.name)]),
  ) as Record<SensitiveKind, string[]>;
  const everyEnvironment = admin || mine.some((team) => team.environments === null);
  const everyBlock = admin || mine.some((team) => team.blocks === null);
  const scopeFrom: Record<string, string[]> = {};

  for (const team of mine) {
    for (const item of [
      ...(everyEnvironment ? [] : (team.environments ?? [])),
      ...(everyBlock ? [] : (team.blocks ?? [])),
    ]) {
      scopeFrom[item] = [...(scopeFrom[item] ?? []), team.name];
    }
  }

  const access: AccessSummary = {
    isAdmin: admin,
    areas,
    simpleOnly: !admin && mine.length > 0 && mine.every((team) => team.simpleOnly),
    showSqlText: admin || sensitiveFrom["sql-text"].length > 0,
    showLogBodies: admin || sensitiveFrom["log-bodies"].length > 0,
    showRequestDetails: admin || sensitiveFrom["request-details"].length > 0,
    environments: everyEnvironment ? null : [...new Set(mine.flatMap((team) => team.environments ?? []))],
    blocks: everyBlock ? null : [...new Set(mine.flatMap((team) => team.blocks ?? []))],
    teams: mine.map((team) => team.name),
  };

  return { access, teams: mine.map((team) => ({ id: team.id, name: team.name })), areaFrom, sensitiveFrom, scopeFrom };
}

/** An Admin's access: every area at edit, every block. */
export const adminAccess: AccessSummary = accessOf("dana", "Admin").access;

/** Ana's access: Support's few areas to read, kept to the Simple view. */
export const supportAccess: AccessSummary = accessOf("ana", "Viewer").access;

/**
 * Lena's access, with a team that also opens Settings and Integrations to view (ADR 0047): she reads every setting,
 * key, channel, and integration, and only Admins change them.
 */
export const settingsViewerAccess: AccessSummary = (() => {
  const { access } = accessOf("lena", "Editor");

  return { ...access, areas: { ...access.areas, settings: "view", integrations: "view" } };
})();

/** Marco's access: Payments and DBA together, as the effective-access mockup shows. */
export const marcoAccess: UserAccess = accessOf("marco", "Editor");

/**
 * A signed-in person for a test.
 *
 * @param role - Their role.
 * @param access - Their access, or undefined for a server older than teams.
 * @returns The session.
 */
export function sessionWith(role: Role, access?: AccessSummary): Session {
  return {
    id: role === "Admin" ? "dana" : "ana",
    email: role === "Admin" ? "dana.kim@example.com" : "ana.silva@example.com",
    displayName: role === "Admin" ? "Dana Kim" : "Ana Silva",
    role,
    timeZone: null,
    look: { chosen: null, default: "console", mayChoose: true },
    mayReadAudit: role === "Admin",
    access,
  };
}

/**
 * The session of an Admin viewing Veyra as Lena, with Settings and Integrations to view (ADR 0047): a read-only
 * preview, where every change is refused.
 *
 * @returns The session.
 */
export function previewSession(): Session {
  return {
    ...sessionWith("Editor", settingsViewerAccess),
    id: "lena",
    email: "lena.hoffmann@example.com",
    displayName: "Lena Hoffmann",
    previewBy: { id: "dana", displayName: "Dana Kim" },
  };
}
