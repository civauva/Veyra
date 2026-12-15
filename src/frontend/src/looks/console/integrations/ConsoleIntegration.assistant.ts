import type { AssistantEntry, PageReading } from "../../../assistant/entry";
import type { IntegrationDetails } from "../../../api/types";
import { serverStateWords } from "../../../settings/monitoringFormat";

/** Where the guide is, for "More about this page". */
const guide = "https://github.com/civauva/Veyra/blob/main/docs/integrations/sqlserver.md";

/**
 * How one integration stands now: a stopped Collector, a reading that fails, a failing check, or a login that lacks a
 * permission needs a person; a newer template does not.
 *
 * @param details - The integration as the screen holds it.
 * @returns The line, and the part to start at when something fails.
 */
export function readIntegration(details: IntegrationDetails): PageReading {
  const { integration, collector } = details;
  const pack = details.package;
  const state = serverStateWords(integration.state);
  const failingChecks = details.checks.filter((check) => !check.ok);

  if (!collector.healthy) {
    return {
      verdict: {
        headline: "The Collector is not running.",
        text: `Nothing of ${integration.name} is read until the agent's Collector runs again.`,
        tone: "bad",
      },
      start: "needs",
    };
  }

  if (state.tone === "bad") {
    return {
      verdict: {
        headline: `${state.label}.`,
        text: `${integration.name} is not read; Validate now says why.`,
        tone: "bad",
      },
      start: "status",
    };
  }

  if (failingChecks.length > 0) {
    return {
      verdict: {
        headline: failingChecks.length === 1 ? "One check fails." : `${failingChecks.length} checks fail.`,
        text: `${failingChecks.map((check) => check.name).join(", ")} ${failingChecks.length === 1 ? "reads" : "read"} nothing.`,
        tone: "bad",
      },
      start: "needs",
    };
  }

  if (pack.loginLacks.length > 0) {
    return {
      verdict: {
        headline: "The login lacks a permission.",
        text: `${pack.login} lacks ${pack.loginLacks.join(", ")}; What needs you leads to the script that grants it.`,
        tone: "warn",
      },
      start: "needs",
    };
  }

  const update = pack.version !== pack.latestVersion ? ` Template ${pack.latestVersion} is available.` : "";

  return {
    verdict: {
      headline: state.tone === "wait" ? `${state.label}.` : "Read as it should be.",
      text: `The Collector runs and every check works.${update}`,
      tone: state.tone === "wait" ? "none" : "ok",
    },
  };
}

/**
 * The Assistant's entry for a SQL Server integration's package page (ADR 0071): how its installation, Collector, and
 * validation stand, what each module collected, the checks, the server's health, and the actions. Simple shows the
 * state in a sentence, what needs you with how to fix it, the validation, and the CPU chart (VEY-242).
 */
export const integrationAssistant: AssistantEntry<IntegrationDetails> = {
  route: "integration",
  name: "Integration",
  purpose: "One SQL Server integration: whether the agent reads the server well, and its template and actions.",
  question: (details) => `Is ${details.integration.name} read, and read well?`,
  about: (details) =>
    `A SQL Server in ${details.integration.environment}, read with template ${details.package.version}.`,
  parts: [
    {
      id: "state",
      icon: "state",
      title: "The integration",
      says: "Its template and version, the agent that reads it, and its state in one sentence. Advanced adds the modules on and Edit, which opens Configuration.",
    },
    {
      id: "needs",
      icon: "state",
      title: "What needs you",
      says: "Only when something is wrong: a stopped Collector, a refused configuration, a failed test, failing checks, or a missing permission, each with how to fix it.",
    },
    {
      id: "tabs",
      icon: "list",
      advanced: true,
      title: "Tabs",
      says: "Overview, Configuration with the modules and the connection, Permissions with the grants script, and History.",
    },
    {
      id: "status",
      icon: "state",
      title: "Installation, Collector, validation",
      says: "Whether the agent applied its settings; Validate now tests the login again. Advanced adds whether the template is installed and the Collector runs.",
    },
    {
      id: "collected",
      icon: "chart",
      advanced: true,
      title: "Collected metrics",
      says: "The series each module wrote over the range. A tile opens what its module reads on the server's page.",
    },
    {
      id: "checks",
      icon: "list",
      advanced: true,
      title: "Active checks",
      says: "Each read with the time SQL Server spends on it. A red dot is a read that fails.",
    },
    {
      id: "health",
      icon: "chart",
      title: "Key SQL Server health",
      says: "CPU over the range, which also shows whether data arrives; Advanced adds waits and size. A moment of a chart opens the server then.",
    },
    {
      id: "setup",
      icon: "settings",
      advanced: true,
      title: "Package, actions, next steps",
      says: "The package's facts and login; Update, Roll back, and Remove for Admins; and what the installation still lacks, each a link.",
    },
  ],
  read: readIntegration,
  more: {
    flow: ["SQL Server", "Veyra agent, read-only queries", "OpenTelemetry to Veyra"],
    terms: [
      {
        term: "Collector",
        meaning: "The agent's OpenTelemetry Collector, which runs the reads and sends what they find.",
      },
      { term: "Template", meaning: "The versioned set of reads; Update and Roll back move between versions." },
    ],
    guide,
  },
};
