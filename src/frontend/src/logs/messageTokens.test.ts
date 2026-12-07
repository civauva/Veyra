import { describe, expect, it } from "vitest";

import { messageTokens, type MessageToken } from "./messageTokens";

const victim =
  "Controlling board data failed (Uid: 6804be4d-91bd-449e-9075-66430fe5db2a). Error: " +
  "ControllingBoardImportJobStep FAILED: SqlException: Die Transaktion (Prozess-ID 55) befand sich auf Sperre " +
  "Ressourcen aufgrund eines anderen Prozesses in einer Deadlocksituation und wurde als Deadlockopfer ausgewählt.";

/** The tokens of one kind, by their text. */
function of(tokens: MessageToken[], kind: MessageToken["kind"]): string[] {
  return tokens.filter((token) => token.kind === kind).map((token) => token.text);
}

describe("messageTokens", () => {
  it("messageTokens_DeadlockVictim_MarksItsLeadIdStepExceptionSessionAndKeyWords", () => {
    const tokens = messageTokens(victim);

    expect(tokens[0]).toEqual({ kind: "lead", text: "Controlling board data failed" });
    expect(tokens.find((token) => token.kind === "id")).toEqual({
      kind: "id",
      text: "6804be4d-91bd-449e-9075-66430fe5db2a",
      short: "6804be4d…",
    });
    expect(of(tokens, "failed")).toEqual(["ControllingBoardImportJobStep FAILED"]);
    expect(of(tokens, "exception")).toEqual(["SqlException"]);
    expect(of(tokens, "number")).toEqual(["Prozess-ID 55"]);
    expect(of(tokens, "key")).toEqual(["Deadlocksituation", "Deadlockopfer"]);
  });

  it("messageTokens_AnyMessage_LosesNoCharacter", () => {
    expect(
      messageTokens(victim)
        .map((token) => token.text)
        .join(""),
    ).toBe(victim);
  });

  it("messageTokens_ColonsBetweenParts_AreSeparatorsButNotInsideParentheses", () => {
    const tokens = messageTokens(victim);

    // "Error: ", "FAILED: ", and "SqlException: " part the chain; "(Uid: …)" does not.
    expect(of(tokens, "sep")).toEqual([": ", ": ", ": "]);
  });

  it("messageTokens_LinesAfterTheFirst_AreKeptAsTheRest", () => {
    const tokens = messageTokens("Payment declined\n   at Shop.Pay() in Pay.cs:line 3");

    expect(tokens).toEqual([
      { kind: "lead", text: "Payment declined" },
      { kind: "rest", text: "\n   at Shop.Pay() in Pay.cs:line 3" },
    ]);
  });

  it("messageTokens_LongFirstLineWithoutABreak_HasNoLead", () => {
    const long = `${"word ".repeat(30)}end`;

    expect(messageTokens(long)).toEqual([{ kind: "text", text: long }]);
  });

  it("messageTokens_Durations_AreFigures", () => {
    expect(of(messageTokens("Request finished. Took 1520 ms after a retry"), "number")).toEqual(["1520 ms"]);
  });
});
