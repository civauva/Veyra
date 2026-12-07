/** How an attribute's value is drawn on an opened line (ADR 0062). */
export type ValueShape =
  /** A GUID or a long hex ID: a short chip, with the whole value to copy. */
  | { kind: "id"; short: string }
  /** A path, such as a route: its segments, split by `/`. */
  | { kind: "path"; parts: string[] }
  /** A name in code, such as an action: its segments, split by `.`, the last the one that matters. */
  | { kind: "dotted"; parts: string[]; note?: string }
  /** Anything else: the value as it is. */
  | { kind: "plain" };

const guid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const hex = /^[0-9a-f]{16,}$/i;
const path = /^\/[^\s/]+(?:\/[^\s/]*)+$|^\/[^\s/]+$/;

/** A code name of three or more parts, one of them a type's (capital) name, and what follows it in brackets. */
const dotted = /^([A-Za-z_]\w*(?:\.[A-Za-z_]\w*){2,})(?: (\(.+\)))?$/;

/**
 * What an attribute's value is, so the opened line draws it as one (ADR 0062): an ID as a short chip to copy, a path
 * and a name in code as their segments. A host name, a version, or a sentence stays as it is.
 *
 * @param value - The value.
 * @returns Its shape.
 */
export function valueShape(value: string): ValueShape {
  if (guid.test(value) || hex.test(value)) {
    return { kind: "id", short: `${value.slice(0, 8)}…` };
  }

  if (path.test(value)) {
    return { kind: "path", parts: value.split("/").filter((part) => part !== "") };
  }

  const code = dotted.exec(value);

  if (code?.[1] && /(?:^|\.)[A-Z]/.test(code[1])) {
    const parts = code[1].split(".");

    return code[2] ? { kind: "dotted", parts, note: code[2] } : { kind: "dotted", parts };
  }

  return { kind: "plain" };
}
