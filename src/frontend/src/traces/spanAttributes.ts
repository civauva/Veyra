/** One attribute of a span as the span panel shows it (VEY-166). */
export interface AttributeEntry {
  /** The attribute's key, such as `http.route`. */
  key: string;
  /** The key without its group's namespace, such as `route`. */
  label: string;
  /** The value as sent. */
  value: string;
  /** Whether the value is too long to share a line with its name, so it gets a line of its own. */
  long: boolean;
  /** The label of an entry of the same group with the same value, such as a path equal to the route. */
  sameAs?: string;
  /** The parameters of a query string, in order, decoded. */
  parameters?: [string, string][];
  /** A user agent read as people say it, such as `Chrome 131 on Windows`. */
  reading?: string;
}

/** Attributes that belong together, such as those of the request. */
export interface AttributeGroup {
  /** A stable ID. */
  id: string;
  /** The group's name. */
  label: string;
  /** Whether the group opens unasked: what the request did does, the plumbing does not. */
  open: boolean;
  /** Its attributes, by key. */
  entries: AttributeEntry[];
}

interface GroupDefinition {
  id: string;
  label: string;
  prefixes: string[];
  open: boolean;
}

// In the order the panel lists them; an attribute goes to the first group with one of its prefixes.
const definitions: GroupDefinition[] = [
  { id: "request", label: "Request", prefixes: ["http.", "url.", "rpc.", "graphql."], open: true },
  { id: "database", label: "Database", prefixes: ["db."], open: true },
  { id: "messaging", label: "Messaging", prefixes: ["messaging."], open: true },
  { id: "client", label: "Client", prefixes: ["user_agent.", "client.", "enduser.", "session."], open: true },
  { id: "exception", label: "Exception", prefixes: ["exception."], open: true },
  // error.type is what failed, such as a call's status code 400, which is not an exception (VEY-177).
  { id: "error", label: "Error", prefixes: ["error."], open: true },
  {
    id: "network",
    label: "Server and network",
    prefixes: ["server.", "network.", "net.", "peer.", "tls."],
    open: false,
  },
  { id: "code", label: "Code", prefixes: ["code.", "thread.", "process."], open: false },
  { id: "other", label: "Other", prefixes: [], open: false },
];

const labels: Record<string, string> = { "user_agent.original": "user agent" };

/** Values longer than this get a line of their own. */
const longValue = 40;

/**
 * A span's attributes in groups (VEY-166): the request, the database, the client, and so on, each attribute named
 * without its namespace. A long value gets a line of its own, a query string is taken apart into its parameters, a
 * user agent is read as a browser and a system, and a path equal to the route says so instead of repeating it.
 *
 * @param attributes - The span's attributes.
 * @returns The groups that have attributes, in a fixed order.
 */
export function groupAttributes(attributes: Record<string, string>): AttributeGroup[] {
  const groups = definitions.map((definition) => ({ ...definition, entries: [] as AttributeEntry[] }));
  const other = groups[groups.length - 1];

  for (const [key, value] of Object.entries(attributes).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    const group = groups.find((candidate) => candidate.prefixes.some((prefix) => key.startsWith(prefix))) ?? other;
    const prefix = group?.prefixes.find((candidate) => key.startsWith(candidate)) ?? "";

    group?.entries.push(entryOf(key, labels[key] ?? key.slice(prefix.length), value));
  }

  for (const group of groups) {
    markRepeats(group.entries);
  }

  return groups
    .filter((group) => group.entries.length > 0)
    .map(({ id, label, open, entries }) => ({ id, label, open, entries }));
}

function entryOf(key: string, label: string, value: string): AttributeEntry {
  const entry: AttributeEntry = { key, label, value, long: value.length > longValue };

  if (key === "url.query" && value.length > 0) {
    entry.parameters = queryParameters(value);
  }

  if (key === "user_agent.original") {
    const reading = describeUserAgent(value);

    if (reading) {
      entry.reading = reading;
    }
  }

  return entry;
}

// A path that is the route again, as an endpoint without parameters has, says so instead of repeating it.
function markRepeats(entries: AttributeEntry[]) {
  const route = entries.find((entry) => entry.key === "http.route");
  const path = entries.find((entry) => entry.key === "url.path");

  if (route && path && trimSlash(route.value) === trimSlash(path.value)) {
    path.sameAs = route.label;
  }
}

function trimSlash(value: string): string {
  return value.replace(/^\/+/, "");
}

/**
 * The parameters of a query string, in order, decoded; a part that cannot be decoded is kept as sent.
 *
 * @param query - The query string, with or without its `?`.
 * @returns The names and values; a name without `=` has an empty value.
 */
export function queryParameters(query: string): [string, string][] {
  return query
    .replace(/^\?/, "")
    .split("&")
    .filter((part) => part.length > 0)
    .map((part): [string, string] => {
      const at = part.indexOf("=");

      return at < 0 ? [decode(part), ""] : [decode(part.slice(0, at)), decode(part.slice(at + 1))];
    });
}

function decode(value: string): string {
  try {
    return decodeURIComponent(value.replace(/\+/g, " "));
  } catch {
    return value;
  }
}

const browsers: [RegExp, string][] = [
  [/\bEdg(?:e|A|iOS)?\/(\d+)/, "Edge"],
  [/\bOPR\/(\d+)/, "Opera"],
  [/\b(?:Firefox|FxiOS)\/(\d+)/, "Firefox"],
  [/\b(?:Chrome|CriOS)\/(\d+)/, "Chrome"],
  [/\bVersion\/(\d+)[\d.]*.*\bSafari\//, "Safari"],
];

const systems: [RegExp, string][] = [
  [/\bWindows NT\b/, "Windows"],
  [/\b(?:iPhone|iPad|iPod)\b/, "iOS"],
  [/\bAndroid\b/, "Android"],
  [/\bCrOS\b/, "ChromeOS"],
  [/\bMac OS X\b/, "macOS"],
  [/\bLinux\b/, "Linux"],
];

/**
 * A user agent as people say it: the browser, its major version, and the system, such as `Chrome 131 on Windows`, or
 * the product and version of a program such as `curl 8.4.0`.
 *
 * @param agent - The `user_agent.original` value.
 * @returns The reading, or null when it cannot be read.
 */
export function describeUserAgent(agent: string): string | null {
  for (const [pattern, browser] of browsers) {
    const match = pattern.exec(agent);

    if (match) {
      const system = systems.find(([candidate]) => candidate.test(agent))?.[1];

      return system ? `${browser} ${match[1]} on ${system}` : `${browser} ${match[1]}`;
    }
  }

  const product = /^([A-Za-z][\w.-]*)\/(\d[\w.]*)/.exec(agent);

  return product && product[1] !== "Mozilla" ? `${product[1]} ${product[2]}` : null;
}
