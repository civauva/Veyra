import { describe, expect, it } from "vitest";

import { countWords, logSentence, traceSentence, windowWords } from "./sentences";

describe("Explore's sentences (ADR 0058)", () => {
  const now = new Date("2026-12-03T12:00:00Z");

  it("says a range that ends now as the last of it", () => {
    expect(windowWords(new Date("2026-12-02T12:00:00Z"), now, now)).toBe("in the last 24 hours");
    expect(windowWords(new Date("2026-12-03T11:00:00Z"), now, now)).toBe("in the last hour");
  });

  it("says a window of one's own by its clocks", () => {
    const words = windowWords(new Date("2026-12-03T09:00:00Z"), new Date("2026-12-03T09:20:00Z"), now);

    expect(words.startsWith("in ")).toBe(true);
    expect(words).toContain("–");
  });

  it("counts the lines and their errors", () => {
    expect(logSentence(212, 9, "in the last 24 hours", true)).toBe(
      "212 lines match the query in the last 24 hours. 9 are errors.",
    );
    expect(logSentence(1, 1, "in the last hour", true)).toBe(
      "1 line matches the query in the last hour. It is an error.",
    );
    expect(logSentence(3, 0, "in the last hour", false)).toBe("3 lines arrived in the last hour. None is an error.");
    expect(logSentence(0, 0, "in the last hour", true)).toBe("No line matches the query in the last hour.");
  });

  it("counts the requests and their failures, past the bound too", () => {
    expect(traceSentence(14, 9, "in the last 24 hours", true)).toBe(
      "14 requests match the query in the last 24 hours. 9 failed; they are listed first.",
    );
    expect(traceSentence(20_000, 0, "in the last 7 days", false, true)).toBe(
      "More than 20,000 requests arrived in the last 7 days. None failed.",
    );
  });

  it("shows a count past its bound with a plus", () => {
    expect(countWords(20_000, true)).toBe("20,000+");
    expect(countWords(212, false)).toBe("212");
  });
});
