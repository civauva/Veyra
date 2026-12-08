import type { AssistantEntry } from "../../../assistant/entry";

/** Where the guide is, for "More about this page". */
const guide = "https://github.com/civauva/Veyra/blob/main/docs/integrations/sqlserver.md";

/**
 * The Assistant's entry for the wizard that adds a SQL Server (ADR 0071): five steps, a summary of what will be saved,
 * and what happens after Install. Only Admins see the wizard.
 */
export const integrationNewAssistant: AssistantEntry<null> = {
  route: "integration-new",
  name: "Add a SQL Server",
  purpose:
    "A wizard for Admins that adds a SQL Server for Veyra's agent to read, testing the connection before saving.",
  parts: [
    {
      id: "state",
      icon: "text",
      title: "Add a SQL Server",
      says: "What the agent does with the server. SQL Server guide opens the full guide.",
    },
    {
      id: "steps",
      icon: "list",
      title: "Steps",
      says: "Where the server is, Login, Modules, Validation, and Installation. A step done or next opens it.",
    },
    {
      id: "step",
      icon: "settings",
      title: "The step",
      says: "The fields of the step you are on, such as the address, the login with its script, or each module's interval. What it still needs shows under it.",
    },
    {
      id: "summary",
      icon: "text",
      title: "Integration summary",
      says: "What will be saved: the target, how the agent signs in, the agent, the modules, and the template.",
    },
    {
      id: "next",
      icon: "list",
      title: "What happens next",
      says: "What follows Install, until the first figures arrive within two minutes.",
    },
    {
      id: "buttons",
      icon: "action",
      title: "Back, test, and next",
      says: "Back and Next move between steps; Test connection tries the login through the agent; Install saves the server.",
    },
  ],
  more: {
    flow: ["SQL Server", "Veyra agent, read-only queries", "OpenTelemetry to Veyra"],
    terms: [
      { term: "Module", meaning: "A group of reads with its own interval. Core is always on." },
      { term: "Validation", meaning: "A test through the agent of the login and every permission it needs." },
    ],
    guide,
  },
};
