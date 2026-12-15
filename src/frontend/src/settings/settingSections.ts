import type { AgentsSummary, SettingSection, SettingsPage } from "../api/types";
import { describeValue } from "./settingsFormat";

/**
 * Where the screen is: one of the sections; Logs, the indexed log properties (ADR 0060); Databases or Agents, which
 * manage what Veyra watches (ADR 0019); Code, the repositories that explain stack traces (ADR 0034); Browser, the web
 * apps that send from the browser (ADR 0038); or System, which shows what is set where Veyra is installed.
 */
export type SectionId = SettingSection | "Logs" | "Databases" | "Agents" | "Code" | "Browser" | "Topology" | "System";

/** The sections that hold no settings but pages of their own, shown in either view. */
export const pageSections: SectionId[] = ["Logs", "Databases", "Agents", "Code", "Browser", "Topology"];

/** What the Database monitoring and Agents sections summarise: the server's counts of servers and agents. */
export type Watched = AgentsSummary;

/** A section's name and the sentence that says what it holds. */
export interface SectionInfo {
  /** The section. */
  id: SectionId;
  /** Its title. */
  title: string;
  /** What it holds. */
  intro: string;
}

/** The first section, shown when the address names none. */
const data: SectionInfo = {
  id: "Data",
  title: "Data and retention",
  intro: "How long each kind of data is kept, and how much room it may take. Old days are dropped whole, every hour.",
};

/** The sections in screen order, with their titles and a sentence that says what they hold. */
export const sections: SectionInfo[] = [
  data,
  {
    id: "Logs",
    title: "Logs",
    intro:
      "The log properties indexed for fast queries: equality, prefixes, and comparisons on them stay fast over any range.",
  },
  {
    id: "Appearance",
    title: "Look and feel",
    intro:
      "How the app looks: your own look, the look for everyone who has not picked one, and whether people may pick.",
  },
  {
    id: "Rules",
    title: "Alert rules",
    intro: "The built-in rules behind every alert and the home's weather. A rule switched off opens no new alerts.",
  },
  {
    id: "Databases",
    title: "Database monitoring",
    intro:
      "The database servers Veyra watches. Add one here: Veyra writes its login script and sends the settings to the agent that reads it. Nothing else needs editing.",
  },
  {
    id: "Agents",
    title: "Agents",
    intro:
      "The agents that read your databases for Veyra: the official OpenTelemetry Collector, set up and configured by Veyra.",
  },
  {
    id: "AiAccess",
    title: "AI access",
    intro:
      "Whether AI agents may read Veyra over MCP, the keys they read with, and exactly what each key did, live and added up.",
  },
  {
    id: "Code",
    title: "Code sources",
    intro:
      "Each service's repository, so a frame of its stack traces in Logs shows its code and how often it failed there.",
  },
  {
    id: "Browser",
    title: "Browser apps",
    intro:
      "Web apps that send their errors, failed API calls, and Web Vitals from the browser, each with a key that can only send, its own sites, and its limits.",
  },
  {
    id: "Topology",
    title: "Topology",
    intro:
      "The topology map's systems, the connections the traces cannot see, and what is set on each block. Systems also decide what a team may see.",
  },
  {
    id: "Email",
    title: "Notifications and email",
    intro: "The email server every email channel sends through, how queued messages are sent, and the weekly digest.",
  },
  {
    id: "Security",
    title: "Sign-in and security",
    intro: "Passwords, lockout, how long sessions last, and how long sign-in history is kept.",
  },
  {
    id: "Ingestion",
    title: "Ingestion",
    intro: "How much telemetry may wait in memory to be written before senders are told to retry.",
  },
  {
    id: "Advanced",
    title: "Advanced",
    intro: "Settings most installations never change.",
  },
  {
    id: "System",
    title: "System",
    intro: "Set where Veyra is installed, before the database can be read. Change these in deploy/.env and restart.",
  },
];

/**
 * The title and intro of a section.
 *
 * @param id - The section.
 * @returns Its information; the first section's for an unknown one.
 */
export function sectionInfo(id: SectionId): SectionInfo {
  return sections.find((section) => section.id === id) ?? data;
}

/**
 * Reads the section from the address, falling back to the first.
 *
 * @param value - The `section` query parameter.
 * @returns A known section.
 */
export function sectionFrom(value: string | null): SectionId {
  return sections.find((section) => section.id === value)?.id ?? "Data";
}

/**
 * A short line under a section's name that says what it is set to now, so the list reads as a summary.
 *
 * @param id - The section.
 * @param page - Every setting, with the values in effect and the server's counts of them.
 * @param watched - The server's counts of servers and agents, once loaded.
 * @returns The line.
 */
export function sectionSummary(id: SectionId, page: SettingsPage, watched: Watched | null = null): string {
  const value = (key: string) => page.settings.find((setting) => setting.key === key);
  const shown = (key: string) => {
    const setting = value(key);

    return setting ? describeValue(setting, setting.value) : "—";
  };

  switch (id) {
    case "Data": {
      const days = (key: string) => value(key)?.value ?? "—";

      return `Logs ${days("Veyra:Storage:LogRetentionDays")} · metrics ${days("Veyra:Storage:MetricRetentionDays")} · traces ${days("Veyra:Storage:TraceRetentionDays")} days`;
    }
    case "Rules":
      // The server counts the rules (VEY-68).
      return `${page.rulesOn} of ${page.rules} rules on`;
    case "Databases": {
      if (!watched) {
        return "SQL Server and PostgreSQL";
      }

      const { sqlServers: sql, postgresServers: postgres, needLook: look } = watched;
      const kinds = [
        sql === 0 ? null : sql === 1 ? "1 SQL Server" : `${sql} SQL Servers`,
        postgres === 0 ? null : `${postgres} PostgreSQL`,
      ].filter((kind) => kind !== null);
      const servers = kinds.join(" · ");

      return sql + postgres === 0 ? "No server yet" : look > 0 ? `${servers} · ${look} needs a look` : servers;
    }
    case "Agents": {
      if (!watched) {
        return "Built-in agent";
      }

      return watched.agents === 0 ? "No agent yet" : `${watched.agentsOnline} of ${watched.agents} online`;
    }
    case "Logs":
      return "Indexed properties";
    case "Code":
      return "Repositories behind stack traces";
    case "Browser":
      return "Send keys, sites, and limits";
    case "AiAccess":
      return value("Veyra:Access:AiAccessEnabled")?.value === "true" ? "On · keys and activity" : "Off";
    case "Topology":
      return "Systems, connections, and blocks";
    case "Email":
      return value("Veyra:Alerting:Notifications:Smtp:Host")?.value || "No email server";
    case "Security":
      return `${shown("Veyra:Access:SessionIdleTimeout")} sessions · lockout after ${value("Veyra:Access:LockoutThreshold")?.value ?? "—"}`;
    case "Ingestion":
      return "Queues for logs, metrics, and spans";
    case "Advanced":
      return "Rule checks, paging, caches";
    default:
      return "Database, addresses, keys";
  }
}
