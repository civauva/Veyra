/*
 * What an opened log line already says elsewhere (VEY-203). Loggers repeat the record's own fields as attributes:
 * ASP.NET Core writes the trace as `TraceId`, the span as `SpanId`, and its parent as `ParentId`, and a message
 * template's text often equals the message. An opened line says each thing once: the trace's IDs on its Trace card with
 * the keys that carry them, and the message once with the keys that repeat it named under it.
 */

import type { LogEntry } from "../api/types";

/** A record's attributes with what repeats its message, trace, and span set apart. */
export interface SetApart {
  /** The attributes that say something of their own. */
  attributes: Record<string, string>;
  /** The keys whose value is the record's trace. */
  traceKeys: string[];
  /** The keys whose value is the record's span. */
  spanKeys: string[];
  /** The parent span the record's logger named, or null when it named none or an empty one. */
  parent: string | null;
  /** The keys that carry the parent span. */
  parentKeys: string[];
  /** The keys whose value is the record's message. */
  messageKeys: string[];
}

/** Keys that name the parent span, compared without case, dots, dashes, or underscores. */
const parentNames: ReadonlySet<string> = new Set(["parentid", "parentspanid"]);

/**
 * Sets apart the attributes that repeat the record's message, trace, or span.
 *
 * @param entry - The record.
 * @returns Its own attributes, and the keys of each repeat.
 */
export function setApart(entry: Pick<LogEntry, "attributes" | "body" | "traceId" | "spanId">): SetApart {
  const apart: SetApart = {
    attributes: {},
    traceKeys: [],
    spanKeys: [],
    parent: null,
    parentKeys: [],
    messageKeys: [],
  };
  const message = entry.body.trim();

  for (const [key, value] of Object.entries(entry.attributes)) {
    const lower = value.toLowerCase();

    if (entry.traceId && lower === entry.traceId) {
      apart.traceKeys.push(key);
    } else if (entry.spanId && lower === entry.spanId) {
      apart.spanKeys.push(key);
    } else if (parentNames.has(key.replace(/[._-]/g, "").toLowerCase())) {
      // An empty parent, all zeros, says the span is a root: nothing to show.
      if (!/^0*$/.test(value)) {
        apart.parent = value;
        apart.parentKeys.push(key);
      }
    } else if (message !== "" && value.trim() === message) {
      apart.messageKeys.push(key);
    } else {
      apart.attributes[key] = value;
    }
  }

  return apart;
}
