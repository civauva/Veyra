/*
 * Arranges a record's attributes for reading (VEY-117). Loggers repeat themselves: ASP.NET Core writes the route as
 * `Route` and `http.route`, the trace as `TraceId` beside the record's own trace, and an error middleware its ID as
 * `ErrorId` and `error.id`. The rows here are grouped by what they describe, the same name or value is one row with
 * every key, and the Simple view leaves out what the record already shows elsewhere. Advanced shows every key.
 */

import type { LogEntry } from "../api/types";
import { attributeLabel } from "./attributeNames";

/** One row: a value and every key that carries it. */
export interface AttributeRow {
  /** The keys, the OpenTelemetry one first when there is one. */
  keys: string[];
  /** The plain name of the first key. */
  label: string;
  /** The value. */
  value: string;
}

/** The rows that describe one thing, such as the request. */
export interface AttributeGroup {
  /** The group's name, such as "Request". */
  name: string;
  /** Its rows, in the order the record carries them. */
  rows: AttributeRow[];
}

/** The groups, in the order the inspector shows them, with the dotted prefixes and plain keys each one takes. */
const groups: { name: string; prefixes: string[]; keys: RegExp }[] = [
  { name: "Error", prefixes: ["error.", "exception."], keys: /^(error|fault|exception)/ },
  {
    name: "Request",
    prefixes: ["http.", "url.", "client.", "server.", "network.", "user_agent."],
    keys: /^(request(path|id|method)|connectionid|httpmethod|action(name|id)|route|path|statuscode|querystring)$/,
  },
  { name: "Database", prefixes: ["db."], keys: /^(db|command(text|type|timeout)$|parameters$)/ },
  {
    name: "Code",
    prefixes: ["code.", "otel.scope.", "thread."],
    keys: /^(code|sourcecontext$|caller|eventid$|category$|threadid$)/,
  },
  { name: "User", prefixes: ["enduser.", "user.", "session."], keys: /^(user(id|name)|tenantid|sessionid)$/ },
];

/** Values this long or longer are the same thing when two keys of one group carry them. */
const sameValueLength = 6;

/**
 * The record's attributes, grouped, merged, and, in the Simple view, without what the record shows elsewhere.
 *
 * @param entry - The record: its attributes, and the message, trace, and span they may repeat.
 * @param advanced - Whether the Advanced view asks, which shows every key.
 * @param leftOut - Keys the inspector shows in blocks of their own, such as the exception's.
 * @returns The groups that have rows, in a fixed order, with "Other" last.
 */
export function groupAttributes(
  entry: Pick<LogEntry, "attributes" | "body" | "traceId" | "spanId">,
  advanced: boolean,
  leftOut: ReadonlySet<string> = new Set(),
): AttributeGroup[] {
  const found = new Map<string, AttributeRow[]>();

  for (const [key, value] of Object.entries(entry.attributes)) {
    if (leftOut.has(key) || (!advanced && shownElsewhere(key, value, entry))) {
      continue;
    }

    const name = groupOf(key);
    const rows = found.get(name) ?? [];
    const same = rows.find((row) => row.value === value && (sameName(row, key) || value.length >= sameValueLength));

    if (same) {
      merge(same, key);
    } else {
      rows.push({ keys: [key], label: attributeLabel(key), value });
    }

    found.set(name, rows);
  }

  return [...groups.map((group) => group.name), "Other"]
    .filter((name) => found.has(name))
    .map((name) => ({ name, rows: found.get(name) ?? [] }));
}

/**
 * The group a key belongs to.
 *
 * @param key - The key.
 * @returns The group's name, or "Other".
 */
function groupOf(key: string): string {
  const plain = normal(key);

  return (
    groups.find((group) => group.prefixes.some((prefix) => key.startsWith(prefix)) || group.keys.test(plain))?.name ??
    "Other"
  );
}

/**
 * Whether the record already shows what a key says: its trace and span under Correlation, an empty parent span, and
 * the message it starts with.
 */
function shownElsewhere(key: string, value: string, entry: Pick<LogEntry, "body" | "traceId" | "spanId">): boolean {
  const plain = normal(key);
  const lower = value.toLowerCase();

  if (plain === "traceid" || plain === "spanid") {
    return lower === entry.traceId || lower === entry.spanId;
  }

  if (plain === "parentid" || plain === "parentspanid") {
    return /^0+$/.test(value) || lower === entry.spanId;
  }

  return plain === "message" && value.trim() !== "" && entry.body.startsWith(value.trim());
}

/** Whether a key has the same plain name as a row. */
function sameName(row: AttributeRow, key: string): boolean {
  return row.label.toLowerCase() === attributeLabel(key).toLowerCase();
}

/** Adds a key to a row, putting an OpenTelemetry key, which has dots, first and naming the row by it. */
function merge(row: AttributeRow, key: string) {
  if (key.includes(".") && !row.keys[0]?.includes(".")) {
    row.keys.unshift(key);
    row.label = attributeLabel(key);
  } else {
    row.keys.push(key);
  }
}

/** A key in lower case without its separators, so `Request_Path`, `requestPath`, and `RequestPath` are one. */
function normal(key: string): string {
  return key.toLowerCase().replace(/[^a-z0-9]/g, "");
}
