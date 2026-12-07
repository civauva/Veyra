import { describe, expect, it } from "vitest";

import { valueShape } from "./valueShape";

describe("valueShape", () => {
  it("valueShape_Guid_IsAnIdShownByItsFirstEightCharacters", () => {
    expect(valueShape("6804be4d-91bd-449e-9075-66430fe5db2a")).toEqual({ kind: "id", short: "6804be4d…" });
  });

  it("valueShape_LongHex_IsAnId", () => {
    expect(valueShape("4bf92f3577b34da6a3ce929d0e0e4736")).toEqual({ kind: "id", short: "4bf92f35…" });
  });

  it("valueShape_Path_IsItsSegments", () => {
    expect(valueShape("/api/boards/42/import")).toEqual({ kind: "path", parts: ["api", "boards", "42", "import"] });
  });

  it("valueShape_DottedName_IsItsSegmentsWithWhatFollowsKeptAside", () => {
    expect(valueShape("VPower2.Api.Controllers.BoardsController.Import (VPower2.Api)")).toEqual({
      kind: "dotted",
      parts: ["VPower2", "Api", "Controllers", "BoardsController", "Import"],
      note: "(VPower2.Api)",
    });
  });

  it("valueShape_HostNameOrVersion_IsPlain", () => {
    expect(valueShape("app-01.example.com")).toEqual({ kind: "plain" });
    expect(valueShape("2.3.1")).toEqual({ kind: "plain" });
  });

  it("valueShape_Sentence_IsPlain", () => {
    expect(valueShape("Board import finished in 12 ms")).toEqual({ kind: "plain" });
    expect(valueShape("/")).toEqual({ kind: "plain" });
  });
});
