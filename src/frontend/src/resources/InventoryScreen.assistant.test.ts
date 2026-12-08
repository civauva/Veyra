import { describe, expect, it } from "vitest";

import { readInventory } from "./InventoryScreen.assistant";

describe("the Inventory's reading", () => {
  it("says how many things need you and starts at the list", () => {
    const reading = readInventory({ needYou: 3, fine: 12 });

    expect(reading.verdict).toMatchObject({ headline: "3 things need you.", tone: "warn" });
    expect(reading.start).toBe("list");
  });

  it("says how many are fine when nothing needs you", () => {
    const reading = readInventory({ needYou: 0, fine: 12 });

    expect(reading.verdict).toMatchObject({ headline: "Nothing needs you.", tone: "ok" });
    expect(reading.verdict.text).toContain("All 12 things");
    expect(reading.start).toBeUndefined();
  });
});
