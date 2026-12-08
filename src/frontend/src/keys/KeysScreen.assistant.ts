import type { AssistantEntry } from "../assistant/entry";

/** Where the guide is, for "More about this page". */
const guide = "https://github.com/civauva/Veyra/blob/main/docs/architecture/ingestion.md";

/**
 * The Assistant's entry for the Ingestion keys screen (ADR 0071): the keys senders present, the form that creates
 * one, and revoking.
 */
export const keysAssistant: AssistantEntry<null> = {
  route: "keys",
  name: "Ingestion keys",
  purpose: "The keys senders present to send telemetry. Admins create, limit, and revoke them, one per sender.",
  parts: [
    {
      id: "intro",
      icon: "text",
      title: "How senders use a key",
      says: "Each sender presents its key in the Authorization header, so one can be revoked without touching the others.",
    },
    {
      id: "create",
      icon: "key",
      title: "Create a key",
      says: "For Admins: a name, the environments it may send, and an end date. The new key shows once, with Copy.",
    },
    {
      id: "keys",
      icon: "table",
      title: "The keys",
      says: "Each key with its first characters, environments, last use, end, lowest level, and state. Admins change the lowest level, revoke a key, or delete a revoked one.",
    },
  ],
  more: {
    flow: [],
    terms: [
      { term: "Lowest level", meaning: "Log lines below it are dropped as they arrive, before they are stored." },
      { term: "Revoked", meaning: "The key stops working within 30 seconds and never works again." },
    ],
    guide,
  },
};
