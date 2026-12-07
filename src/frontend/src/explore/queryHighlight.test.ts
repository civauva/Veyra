import { describe, expect, it } from "vitest";

import type { LogQueryTerm } from "../api/types";
import { highlightParts } from "./queryHighlight";

/** A term as the server would locate it in the text. */
function term(text: string, written: string, extra: Partial<LogQueryTerm> = {}): LogQueryTerm {
  const start = text.indexOf(written);

  return { field: "attribute", op: ":", value: "", key: null, start, end: start + written.length, ...extra };
}

/** The parts as "kind:text" pairs, which read more easily in a failure. */
function read(parts: ReturnType<typeof highlightParts>): string[] {
  return parts.map((part) => `${part.kind}${part.negated ? "!" : ""}${part.bad ? "~" : ""}:${part.text}`);
}

describe("highlightParts", () => {
  it("splits each term into its name, its operator, and its value, and marks the joints between them", () => {
    const text = "service:orders AND (Elapsed>2000 OR -Tenant:acme) timeout";
    const terms = [
      term(text, "service:orders", { field: "service" }),
      term(text, "Elapsed>2000", { op: ">", key: "Elapsed", alternative: true }),
      term(text, "Tenant:acme", { key: "Tenant", negated: true, alternative: true }),
      term(text, "timeout", { field: "text", op: null }),
    ];

    expect(read(highlightParts(text, terms, null))).toEqual([
      "name:service",
      "op::",
      "value:orders",
      "space: ",
      "joint:AND",
      "space: ",
      "bracket:(",
      "name:Elapsed",
      "op:>",
      "value:2000",
      "space: ",
      "joint:OR",
      "space: ",
      "joint:-",
      "name!:Tenant",
      "op!::",
      "value!:acme",
      "bracket:)",
      "space: ",
      "word:timeout",
    ]);
  });

  it("reads a list and a has: term by their keywords", () => {
    const text = "Tenant in [acme, initech] has:Region";
    const terms = [
      term(text, "Tenant in [acme, initech]", { op: "in", key: "Tenant" }),
      term(text, "has:Region", { op: "has", key: "Region" }),
    ];

    expect(read(highlightParts(text, terms, null))).toEqual([
      "name:Tenant",
      "op: in ",
      "value:[acme, initech]",
      "space: ",
      "op:has:",
      "name:Region",
    ]);
  });

  it("underlines from where the server stopped to the end of that word", () => {
    expect(read(highlightParts("service: AND x", [], 9))).toEqual([
      "plain:service:",
      "space: ",
      "joint~:AND",
      "space: ",
      "plain:x",
    ]);
  });

  it("underlines a space after the text when the server stopped at its end", () => {
    expect(read(highlightParts("service:", [], 8))).toEqual(["plain:service:", "space~: "]);
  });

  it("leaves text the terms do not cover plain, as while the newest words are still being read", () => {
    const text = "service:orders level";
    const terms = [term(text, "service:orders", { field: "service" })];

    expect(read(highlightParts(text, terms, null)).slice(-2)).toEqual(["space: ", "plain:level"]);
  });
});
