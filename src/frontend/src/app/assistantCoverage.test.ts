import { describe, expect, it } from "vitest";

import { routes } from "./routes";
import { entriesToDo } from "./assistantCoverage";
import type { AssistantEntry } from "../assistant/entry";

/** Every entry, by its file: `<screen>.assistant.ts`, beside its screen (ADR 0070). */
const entries: Record<string, AssistantEntry<unknown>[]> = Object.fromEntries(
  Object.entries(import.meta.glob<Record<string, unknown>>("/src/**/*.assistant.ts", { eager: true })).map(
    ([path, module]) => [
      path,
      Object.values(module).filter(
        (value): value is AssistantEntry<unknown> =>
          typeof value === "object" && value !== null && "route" in value && "parts" in value,
      ),
    ],
  ),
);

/** Every screen's code, to find the marks of each entry's parts and figures. */
const screens: Record<string, string> = import.meta.glob<string>(["/src/**/*.tsx", "!/src/**/*.test.tsx"], {
  query: "?raw",
  import: "default",
  eager: true,
});

/** The code of every screen in a folder. */
function folderCode(path: string): string {
  const folder = path.slice(0, path.lastIndexOf("/") + 1);

  return Object.entries(screens)
    .filter(([file]) => file.startsWith(folder) && !file.slice(folder.length).includes("/"))
    .map(([, code]) => code)
    .join("\n");
}

const covered = Object.values(entries)
  .flat()
  .map((entry) => entry.route);

describe("the Assistant's entries", () => {
  it("cover every route, or the route is still to do", () => {
    const missing = routes.map((route) => route.id).filter((id) => !covered.includes(id) && !entriesToDo.includes(id));

    expect(missing).toEqual([]);
  });

  it("leave the list of routes still to do only shrinking: a route with an entry is not on it", () => {
    expect(entriesToDo.filter((id) => covered.includes(id))).toEqual([]);
    expect(entriesToDo.filter((id) => !routes.some((route) => route.id === id))).toEqual([]);
    expect(covered.filter((id) => !routes.some((route) => route.id === id))).toEqual([]);
  });

  it("have every part and figure marked on a screen beside them", () => {
    const unmarked = Object.entries(entries).flatMap(([path, list]) => {
      const code = folderCode(path);

      return list.flatMap((entry) => [
        ...entry.parts
          .filter((part) => !code.includes(`part="${part.id}"`))
          .map((part) => `${entry.route}: part ${part.id}`),
        ...(entry.figures ?? [])
          .filter((figure) => !code.includes(`assistant="${figure.id}"`) && !code.includes(`figure="${figure.id}"`))
          .map((figure) => `${entry.route}: figure ${figure.id}`),
      ]);
    });

    expect(unmarked).toEqual([]);
  });

  it("name figures only of their own parts, and IDs only once", () => {
    for (const entry of Object.values(entries).flat()) {
      const parts = entry.parts.map((part) => part.id);
      const figures = (entry.figures ?? []).map((figure) => figure.id);

      expect(new Set(parts).size).toBe(parts.length);
      expect(new Set(figures).size).toBe(figures.length);
      expect((entry.figures ?? []).filter((figure) => !parts.includes(figure.part))).toEqual([]);
    }
  });
});
