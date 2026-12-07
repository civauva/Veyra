/** What a piece of a log message is, which says how the opened line draws it (ADR 0062). */
export type MessageTokenKind =
  /** The opening words, up to the first bracket, colon, or full stop: what happened. */
  | "lead"
  /** A GUID or a long hex ID, drawn short. */
  | "id"
  /** A step that failed, such as `ImportJobStep FAILED`. */
  | "failed"
  /** An exception's type, such as `SqlException`. */
  | "exception"
  /** A figure that matters: a session, an error number, or a duration. */
  | "number"
  /** A word that names the trouble, such as a deadlock or a timeout. */
  | "key"
  /** A colon between the parts of a chain of errors, drawn as a chevron. */
  | "sep"
  /** The rest of the first line. */
  | "text"
  /** The lines after the first, such as a stack trace a logger put in the message. */
  | "rest";

/** A piece of a log message. Joined in order, the pieces' texts give the message back unchanged. */
export interface MessageToken {
  /** What it is. */
  kind: MessageTokenKind;
  /** Its text, as the message has it. */
  text: string;
  /** For an ID, its first eight characters, which the line shows. */
  short?: string;
}

/** The longest lead: a longer opening is a sentence of its own, not a headline. */
const longestLead = 80;

/**
 * The pieces of the first line worth drawing, in the order the alternatives are tried: IDs, a failed step, an
 * exception, a figure that matters, a word naming the trouble, and a colon between parts.
 */
const pieces = new RegExp(
  [
    String.raw`(?<id>\b[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\b|\b[0-9a-fA-F]{16,}\b)`,
    String.raw`(?<failed>\b[\w.]+ FAILED\b)`,
    String.raw`(?<exception>\b[A-Z]\w*(?:Exception|Error)\b)`,
    String.raw`(?<number>\b(?:Process ID|Prozess-ID|[Ss]ession|SPID|spid|[Ee]rror) \d+\b|\b\d+(?:\.\d+)? ?(?:ms|s|min)\b)`,
    String.raw`(?<key>\b\w*[Dd]eadlock\w*\b|\btimed out\b|\b[Tt]imeout\b)`,
    String.raw`(?<sep>(?<=[A-Za-z]): )`,
  ].join("|"),
  "g",
);

/**
 * Splits a log message into the pieces the opened line draws (ADR 0062): its lead in bold, IDs short, a failed step,
 * an exception, the figures and words that matter, and chevrons between the parts of a chain of errors. Colons inside
 * brackets, such as `(Uid: …)`, part nothing. Lines after the first are kept as one piece, as the message has them.
 *
 * @param body - The message.
 * @returns The pieces, in order; joined, they are the message.
 */
export function messageTokens(body: string): MessageToken[] {
  const lineEnd = body.indexOf("\n");
  const first = lineEnd < 0 ? body : body.slice(0, lineEnd);
  const tokens: MessageToken[] = [];
  const leadEnd = leadLength(first);

  if (leadEnd > 0) {
    tokens.push({ kind: "lead", text: first.slice(0, leadEnd) });
  }

  const line = first.slice(leadEnd);
  let at = 0;

  for (const match of line.matchAll(pieces)) {
    const before = line.slice(at, match.index);
    const depth = depthChange(line.slice(0, match.index));
    const [kind, text] = Object.entries(match.groups ?? {}).find(([, value]) => value !== undefined) ?? ["text", ""];

    if (kind === "sep" && depth > 0) {
      continue;
    }

    push(tokens, { kind: "text", text: before });
    tokens.push(
      kind === "id" ? { kind: "id", text, short: `${text.slice(0, 8)}…` } : { kind: kind as MessageTokenKind, text },
    );
    at = match.index + text.length;
  }

  push(tokens, { kind: "text", text: line.slice(at) });

  if (lineEnd >= 0) {
    tokens.push({ kind: "rest", text: body.slice(lineEnd) });
  }

  return tokens;
}

/** Adds a plain piece, joined to a plain piece before it, and nothing for no text. */
function push(tokens: MessageToken[], token: MessageToken) {
  const last = tokens.at(-1);

  if (token.text === "") {
    return;
  }

  if (last?.kind === "text" && token.kind === "text") {
    last.text += token.text;
  } else {
    tokens.push(token);
  }
}

/** How many brackets a piece of text leaves open. */
function depthChange(text: string): number {
  let change = 0;

  for (const letter of text) {
    if (letter === "(") {
      change += 1;
    } else if (letter === ")") {
      change -= 1;
    }
  }

  return change;
}

/** Where the lead ends: at the first bracket, colon, or full stop, or the line's end, if near enough; else 0. */
function leadLength(line: string): number {
  const stops = [" (", ": ", ". "].map((stop) => line.indexOf(stop)).filter((index) => index > 0);
  const end = stops.length > 0 ? Math.min(...stops) : line.length;

  return end <= longestLead && /\p{L}{3}/u.test(line.slice(0, end)) ? end : 0;
}
