import type { LogQueryTerm } from "../api/types";

/** What a part of the query is, which decides its colour in the bar. */
export type QueryPartKind = "name" | "op" | "value" | "word" | "joint" | "bracket" | "space" | "plain";

/** A run of the query's text drawn in one way. */
export interface QueryPart {
  /** The text, as written. */
  text: string;
  /** What it is. */
  kind: QueryPartKind;
  /** Whether it belongs to a term under `NOT` or `-`. */
  negated: boolean;
  /** Whether the server stopped reading here, so it is underlined. */
  bad: boolean;
}

/** One character's drawing, before the runs are joined. */
interface Mark {
  kind: QueryPartKind;
  negated: boolean;
  bad: boolean;
}

/**
 * The query's text in parts to draw behind the bar (ADR 0060): each term's name, operator, and value, the words of
 * the message, and the joints and brackets between them. The terms are where the server located them, so the bar
 * never parses the query itself; text the terms do not cover, as the newest words not yet read, stays plain, apart
 * from the joints and brackets it holds.
 *
 * @param text - The query as written.
 * @param terms - Its terms, as the server located them in this text or in the part of it it has read.
 * @param problem - Where the server stopped reading it, or null when it read it.
 * @returns The parts, in order, which together are the text; with one more space when the server stopped at its end.
 */
export function highlightParts(text: string, terms: readonly LogQueryTerm[], problem: number | null): QueryPart[] {
  const marks: Mark[] = Array.from({ length: text.length }, (_, at) => ({
    kind: /\s/.test(text[at] ?? "") ? "space" : "plain",
    negated: false,
    bad: false,
  }));

  markGaps(text, marks);

  for (const one of terms) {
    if (one.start >= 0 && one.end <= text.length && one.start < one.end) {
      markTerm(text, one, marks);
    }
  }

  if (problem !== null && problem >= text.length) {
    marks.push({ kind: "space", negated: false, bad: true });
  } else if (problem !== null && problem >= 0) {
    markProblem(text, problem, marks);
  }

  return join(problem !== null && problem >= text.length ? `${text} ` : text, marks);
}

/** Marks the joints, brackets, and the `-` that negates a term; the terms drawn over them later win. */
function markGaps(text: string, marks: Mark[]): void {
  for (const match of text.matchAll(/(?<![^\s()])(AND|OR|NOT)(?![^\s()])|[()]|(?<![^\s(])-(?=\S)/g)) {
    const kind: QueryPartKind = match[0] === "(" || match[0] === ")" ? "bracket" : "joint";

    for (let at = match.index; at < match.index + match[0].length; at++) {
      marks[at] = { negated: false, bad: false, kind };
    }
  }
}

/** Marks one term: its name, operator, and value, or the whole of it as a word. */
function markTerm(text: string, one: LogQueryTerm, marks: Mark[]): void {
  const negated = one.negated === true;
  const from = one.start;

  const paint = (start: number, end: number, kind: QueryPartKind) => {
    for (let at = start; at < end; at++) {
      marks[at] = { kind, negated, bad: false };
    }
  };

  const written = text.slice(from, one.end);

  if (one.op === null) {
    paint(from, one.end, "word");

    return;
  }

  if (one.op === "has" && written.startsWith("has:")) {
    paint(from, from + 4, "op");
    paint(from + 4, one.end, "name");

    return;
  }

  const op = one.op === "in" ? /\s+in\s*(?=\[)/.exec(written) : locate(written, one.op);

  if (!op) {
    paint(from, one.end, "word");

    return;
  }

  paint(from, from + op.index, "name");
  paint(from + op.index, from + op.index + op[0].length, "op");
  paint(from + op.index + op[0].length, one.end, "value");
}

/** Where an operator first stands in a term's text, as a match. */
function locate(written: string, op: string): RegExpExecArray | null {
  const escaped = op.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  return new RegExp(escaped).exec(written);
}

/** Underlines from where the server stopped to the end of the word it stopped in, at least one character. */
function markProblem(text: string, problem: number, marks: Mark[]): void {
  let end = problem + 1;

  while (end < text.length && !/\s/.test(text[end] ?? "")) {
    end += 1;
  }

  for (let at = problem; at < end; at++) {
    const mark = marks[at];

    if (mark) {
      mark.bad = true;
    }
  }
}

/** Joins the characters drawn alike into runs. */
function join(text: string, marks: Mark[]): QueryPart[] {
  const parts: QueryPart[] = [];

  marks.forEach((mark, at) => {
    const last = parts.at(-1);

    if (last && last.kind === mark.kind && last.negated === mark.negated && last.bad === mark.bad) {
      last.text += text[at];
    } else {
      parts.push({ text: text[at] ?? "", ...mark });
    }
  });

  return parts;
}
