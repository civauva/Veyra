import { describe, expect, it } from "vitest";

/*
 * No screen links to the addresses Explore replaced (ADR 0058): `/logs`, `/traces`, and `/metrics` only redirect now,
 * and a link through a redirect loses the trail and shows the old address in the history for a moment. Every link
 * into Explore is built by the helpers of explore/exploreAddress.ts, which keep the range and write the terms.
 *
 * This test reads every source file, leaving out tests, and fails when one writes an address that starts with
 * `/logs`, `/traces`, or `/metrics` and ends there or goes on with a query: `"/logs"`, `"/traces?show=failed"`, or
 * `` `/metrics?${search}` ``. A trace's own page, `/traces/<id>`, is not one of them. The redirects themselves and
 * the helpers are allowed by name below.
 */

/** The files that may still write the old addresses, each with why. */
const allowed: Record<string, string> = {
  "app/moved.tsx": "the redirects from the old addresses to Explore",
  "explore/exploreAddress.ts": "where an old address leads now, for the redirects",
};

const sources: Record<string, string> = Object.fromEntries(
  Object.entries(
    import.meta.glob<string>(["/src/**/*.{ts,tsx}", "!/src/**/*.test.{ts,tsx}", "!/src/test/**"], {
      query: "?raw",
      import: "default",
      eager: true,
    }),
  ).map(([path, code]) => [path.slice("/src/".length), code]),
);

/** Whether a file writes an old address, comments left out, so a comment that names one does not count. */
function writesOldAddress(file: string): boolean {
  const code = (sources[file] ?? "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

  return /["'`]\/(logs|traces|metrics)(?=["'`?]|\$\{)/.test(code);
}

describe("no screen links to the old addresses", () => {
  const files = Object.keys(sources);

  it("NoOldAddresses_EverySourceOutsideTheRedirects_LinksIntoExplore", () => {
    const old = files.filter(writesOldAddress).filter((file) => !(file in allowed));

    expect(old, "Build links into Explore with explore/exploreAddress.ts (docs/guides/explore.md)").toEqual([]);
  });

  it("NoOldAddresses_AllowList_NamesOnlyFilesThatStillWriteThem", () => {
    const stale = Object.keys(allowed).filter((file) => !files.includes(file) || !writesOldAddress(file));

    expect(stale, "Remove these from the list: they no longer write an old address").toEqual([]);
  });
});
