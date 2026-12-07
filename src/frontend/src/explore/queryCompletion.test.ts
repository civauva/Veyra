import { describe, expect, it } from "vitest";

import { applyCompletion, completionAt } from "./queryCompletion";

/** The completion with the caret at the end of the text. */
const atEnd = (text: string) => completionAt(text, text.length);

describe("completionAt", () => {
  it("completes a bare word as a property's name", () => {
    expect(atEnd("service:orders AND Ten")).toEqual({
      kind: "name",
      property: null,
      prefix: "Ten",
      start: 19,
      end: 22,
    });
  });

  it("completes the value of a property after its colon, or after !=", () => {
    expect(atEnd("Tenant:ac")).toEqual({ kind: "value", property: "Tenant", prefix: "ac", start: 7, end: 9 });
    expect(atEnd("(-Tenant!=")).toEqual({ kind: "value", property: "Tenant", prefix: "", start: 10, end: 10 });
  });

  it("completes a quoted value from inside its quotes", () => {
    expect(atEnd('Tenant:"acme co')).toEqual({
      kind: "value",
      property: "Tenant",
      prefix: "acme co",
      start: 7,
      end: 15,
    });
  });

  it("completes the name after has:", () => {
    expect(atEnd("has:Reg")).toEqual({ kind: "has", property: null, prefix: "Reg", start: 4, end: 7 });
  });

  it("offers nothing for Veyra's own fields, joints, comparisons, or an empty word", () => {
    for (const text of ["service:ord", "env:", "level:warn", "trace:ab", "AND", "OR", "Elapsed>5", "x ", ""]) {
      expect(atEnd(text)).toBeNull();
    }
  });

  it("replaces the whole word the caret stands in", () => {
    expect(completionAt("Tenant:acme AND", 9)).toEqual({
      kind: "value",
      property: "Tenant",
      prefix: "ac",
      start: 7,
      end: 11,
    });
  });
});

describe("applyCompletion", () => {
  /** Writes a suggestion where the caret stands, failing the test when nothing is completed there. */
  function write(text: string, caret: number, suggestion: string) {
    const completion = completionAt(text, caret);

    if (completion === null) {
      throw new Error(`Nothing is completed in "${text}" at ${caret}.`);
    }

    return applyCompletion(text, completion, suggestion);
  }

  it("writes a name with its colon, so its values are offered next", () => {
    const text = "service:orders AND Ten";

    expect(write(text, text.length, "Tenant")).toEqual({
      text: "service:orders AND Tenant:",
      caret: 26,
    });
  });

  it("writes a value, quoted when it needs quotes, and a space after it", () => {
    expect(write("Tenant:ac AND x", 9, "acme co")).toEqual({
      text: 'Tenant:"acme co" AND x',
      caret: 17,
    });
  });

  it("writes the name after has: with a space after it", () => {
    expect(write("has:Reg", 7, "Region")).toEqual({ text: "has:Region ", caret: 11 });
  });
});
