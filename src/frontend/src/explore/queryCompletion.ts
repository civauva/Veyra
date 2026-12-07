import { quoteValue } from "../logs/queryText";

/**
 * What the query bar may complete where the caret stands (ADR 0060): a property's name, one of its values, or the
 * name after `has:`. It reads only the word being typed, to know what to ask the server for; the server still parses
 * the whole query.
 */
export interface QueryCompletion {
  /** `name` for a bare word, `value` after `name:` or `name!=`, `has` after `has:`. */
  kind: "name" | "value" | "has";
  /** The property whose values are asked for; null for names. */
  property: string | null;
  /** What has been typed of the name or the value, without an opening quote. */
  prefix: string;
  /** Where the replaced text starts. */
  start: number;
  /** Where it ends, exclusive: the end of the word the caret stands in. */
  end: number;
}

/** Fields of Veyra's own, whose values do not come from the property catalog. */
const ownFields = new Set(["service", "env", "environment", "host", "level", "trace", "span", "stack", "time"]);

/** The joints of the language, which are never completed. */
const joints = new Set(["AND", "OR", "NOT"]);

/** A property's name as the language writes it. */
const nameText = "[A-Za-z0-9._/@-]+";

/**
 * What to complete where the caret stands, or nothing.
 *
 * @param text - The query as typed.
 * @param caret - Where the caret stands.
 * @returns The completion, or null where nothing is completed.
 */
export function completionAt(text: string, caret: number): QueryCompletion | null {
  const before = text.slice(0, caret);
  // Inside an open quote the word goes back to the space before the quote, as its value may hold spaces.
  const quotes = (before.match(/(?<!\\)"/g) ?? []).length;
  const open = quotes % 2 === 1 ? before.lastIndexOf('"') : caret;
  let start = open;

  while (start > 0 && !/[\s()[\],]/.test(text[start - 1] ?? "")) {
    start -= 1;
  }

  if (text[start] === "-") {
    start += 1;
  }

  let end = caret;

  while (quotes % 2 === 0 && end < text.length && !/[\s()[\],]/.test(text[end] ?? "")) {
    end += 1;
  }

  const word = text.slice(start, caret);
  const valued = new RegExp(`^(${nameText}?)(:|!=)("?)(.*)$`).exec(word);

  if (valued) {
    const [, name = "", op = "", quote = "", prefix = ""] = valued;
    const from = start + name.length + op.length;

    if (name === "has" && op === ":") {
      return quote ? null : { kind: "has", property: null, prefix, start: from, end };
    }

    return ownFields.has(name.toLowerCase()) || !name
      ? null
      : { kind: "value", property: name, prefix, start: from, end };
  }

  if (!new RegExp(`^${nameText}$`).test(word) || joints.has(word)) {
    return null;
  }

  return { kind: "name", property: null, prefix: word, start, end };
}

/**
 * The query with a suggestion written in, and where the caret goes.
 *
 * @param text - The query as typed.
 * @param completion - What was completed, from {@link completionAt}.
 * @param suggestion - The name or the value picked.
 * @returns The new text and the caret's place: after a name's colon, so its values are offered next, or after the
 *   space that follows a value.
 */
export function applyCompletion(
  text: string,
  completion: QueryCompletion,
  suggestion: string,
): { text: string; caret: number } {
  const written =
    completion.kind === "name"
      ? `${suggestion}:`
      : `${completion.kind === "value" ? quoteValue(suggestion) : suggestion} `;
  const after = text.slice(completion.end).replace(/^ /, "");

  return {
    text: `${text.slice(0, completion.start)}${written}${completion.kind === "name" ? text.slice(completion.end) : after}`,
    caret: completion.start + written.length,
  };
}
