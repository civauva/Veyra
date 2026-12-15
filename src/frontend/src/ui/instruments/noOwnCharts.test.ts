import { describe, expect, it } from "vitest";

/*
 * No screen draws a chart of its own (ADR 0058): every chart, grid, and table comes from the instruments in this
 * folder, so each one reads its values under the pointer, takes the keyboard, and leads somewhere from every mark.
 *
 * This test reads every component outside this folder, leaving out tests, and fails when one draws SVG shapes: an
 * `<svg>` or a `<rect>`, `<path>`, `<polyline>`, `<polygon>`, `<line>`, `<circle>`, or `<ellipse>`. A drawing that is
 * not a chart is allowed by name below, with the reason. A new chart belongs in an instrument instead; a new picture
 * that is not one is added here.
 *
 * It also fails on bars built of HTML: an inline `height` or `width` written as a percentage, as
 * `style={{ height: `${share * 100}%` }}`. Whether such a size is one bar of a chart or a meter of one share in a row
 * cannot be told from the code, since a list is mapped in one place and its row drawn in another, so every file that
 * sizes by percentage is named below with what its sizes are. A percentage height is never allowed: bars that rise
 * side by side are a chart over time or by category, which TimeChart and RankedBars draw.
 */

/** Drawings that are not charts of data over time or by size, each with why it is not an instrument. */
const notCharts: Record<string, string> = {
  // Icons: fixed pictures that stand for a thing or an action.
  "about/UpdateNotice.tsx": "the icon of the notice of a newer build",
  "alerts/LevelMark.tsx": "the picture of an alert's level at the start of its row",
  "assistant/AssistantIcon.tsx": "the Assistant's icon, the picture of its verdict, and the pictures of the parts",
  "assistant/PageMap.tsx": "the Assistant's miniature of the page, each part drawn where it sits",
  "alerts/RuleIcon.tsx": "the icon of each alert rule",
  "app/PreviewBanner.tsx": "the icon of the preview banner",
  "dataflow/DataFlowIcon.tsx": "the icons of the data flow's stations",
  "looks/console/ConsoleIcon.tsx": "Console's icons",
  "looks/console/traces/TraceColumnHeader.tsx": "the funnel icon of a column heading's filter",
  "metrics/MetricCards.tsx": "the icons of the kinds of card",
  "notifications/ChannelIcon.tsx": "the icon of each kind of channel",
  "overview/OverviewBoard.tsx": "the icon of the button that expands a tile",
  "session/EmptyPanels.tsx": "the icon of Show all panels",
  "session/ReadOnlyNotice.tsx": "the icon of the read-only notice",
  "settings/BrowserApps.tsx": "the icon of a browser app",
  "settings/CodeSources.tsx": "the icon of a code source",
  "settings/LogProperties.tsx": "the icon of an indexed log property",
  "things/FactIcon.tsx": "the icons of a thing's facts and actions in its header",
  "ui/HiddenValue.tsx": "the icon of a hidden value",
  "ui/NavIcon.tsx": "the menu's icons",
  "ui/ViewToggle.tsx": "the icons of Simple and Advanced",
  "users/AccessIcon.tsx": "the icons of the access levels",
  // Brand and pictures.
  "ui/BrandMark.tsx": "Veyra's logo",
  "ui/PulseMark.tsx": "the pulse of the brand, a picture without data",
  "auth/AuthPulse.tsx": "the heartbeat on the sign-in page, a picture without data",
  "ui/BlockArt.tsx": "the picture of each kind of block",
  "home/WeatherIcon.tsx": "the weather pictures of the Forecast home",
  "account/LookPreview.tsx": "small pictures of each look, to choose one",
  "twofactor/QrCode.tsx": "the QR code of the authenticator's secret, a code rather than a chart",
  // Maps: places and connections, not values; each has its own keyboard and leads to the thing drawn.
  "city/CityMap.tsx": "the City's lots and roads (ADR 0052)",
  "overview/HeadlineHero.tsx": "the ring of every thing watched, a segment per thing that opens it (ADR 0081)",
  "city/Skyline.tsx": "the City's skyline band (ADR 0053)",
  "topology/TopologyMap.tsx": "the topology map's frame (ADR 0043)",
  "topology/TopologyParts.tsx": "the topology map's blocks and connections (ADR 0043)",
  "topology/DependenciesPanel.tsx": "a service's dependencies, drawn as the topology map (ADR 0043)",
  "topomaps/TopologyMapCanvas.tsx": "a topology map's zones, blocks, and lines, as people draw them (ADR 0078)",
  "topomaps/TopologyMapEditTools.tsx":
    "the minimap: a topology map drawn small with the part in view (ADR 0080), and the align pictures",
  "ui/ZoomCanvas.tsx": "the zoom canvas the maps are drawn on (ADR 0048)",
  // One event drawn as what took part in it, not values.
  "looks/console/explore/DeadlockGraph.tsx": "a deadlock's sessions and the tables they held and waited for (ADR 0062)",
  // Connections, not values.
  "looks/console/traces/DrillSteps.tsx": "the arrows from a picked row to the step it opened (ADR 0086)",
  // Single figures drawn as a ring, which say one value in words beside them.
  "metrics/Ring.tsx": "one share as a ring, with its value in words",
  "users/Posture.tsx": "the security posture's one score as a ring",
  "account/AccountScreen.tsx": "the rings of the roles, with the person's own marked",
  "users/AddUserPanel.tsx": "the small rings of the role being given",
};

/** Files that size HTML by a percentage width, each with why the sizes are meters, not a chart. */
const meters: Record<string, string> = {
  "account/AccountScreen.tsx": "how long the new password is, against the length that is enough",
  "alerts/AlertsScreen.tsx": "where an alert was open within the range, inside its row, which is the link",
  "dataflow/DataFlowView.tsx": "how full a queue is, a meter with its value",
  "home/large/BlocksPanel.tsx": "how full a host's disk is, inside its tile, which is the link",
  "looks/console/city/CityHome.tsx":
    "one district's blocks split into on fire, glowing, and calm, each a share of that district alone, beside its count",
  "looks/console/traces/NPlusOneCards.tsx": "a repeated statement's share of the trace's time, beside it in words",
  "settings/SettingCard.tsx":
    "a rule's levels on one scale beside the fields that set them, hidden from screen readers",
  "looks/console/jobs/ConsoleJob.tsx":
    "a run's records processed, and each step's time against the longest, in its row",
  "metrics/ContainerPanel.tsx": "a container's memory against its limit, in its row",
  "metrics/RoutesArea.tsx": "a route's share of the time, in its row of the table",
  "looks/console/traces/DrillSteps.tsx":
    "a row's time against the largest of its step, in its row beside its time, and a span's place on the click",
  "metrics/ServiceClicks.tsx":
    "an action's click time against the slowest, in its row beside its time, and how much a catch rule caught of its most",
  "resources/ResourceScreen.tsx": "a share, such as a disk's fill, beside its percentage in a row",
  "traces/TraceTable.tsx": "a trace's duration against the slowest, in its row, which is the link",
  "twofactor/CodeField.tsx": "how long the code has left",
};

/**
 * The source of every component under src, by its path relative to src, leaving out tests and the instruments
 * themselves. Vite reads the files as text when the test is built, so the test needs no file system of its own.
 */
const sources: Record<string, string> = Object.fromEntries(
  Object.entries(
    import.meta.glob<string>(["/src/**/*.tsx", "!/src/**/*.test.tsx", "!/src/ui/instruments/**"], {
      query: "?raw",
      import: "default",
      eager: true,
    }),
  ).map(([path, code]) => [path.slice("/src/".length), code]),
);

/** Whether a component draws SVG shapes, comments left out, so words such as `<line>` in a comment do not count. */
function draws(file: string): boolean {
  const code = (sources[file] ?? "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

  return /<(svg|rect|path|polyline|polygon|line|circle|ellipse)[\s/>]/.test(code);
}

/**
 * The sizes some code writes as a percentage of an inline style, comments left out: `height` or `width`. A size counts
 * when its value is a template that ends in `%`; or a name, or a call of a name, that the code sets to such a template,
 * as `const share = (count: number) => ...%` and then `width: share(3)`; or a template that uses one. A percentage
 * that comes from further away, as from another file, is not found.
 */
function percentSizesOf(source: string): Set<"height" | "width"> {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  const sizes = new Set<"height" | "width">();
  // Names set to a percentage, or to a function that returns one: `const name = ...%` or `const name = (...) => ...%`.
  const names = [...code.matchAll(/\bconst\s+(\w+)\s*=\s*(?:(?:\([^)]*\)|\w+)\s*=>\s*)?`[^`]*%`/g)].map(
    (match) => match[1] ?? "",
  );
  const any = names.join("|");
  const value = names.length > 0 ? String.raw`(?:${any})\b|` + "`[^`]*\\$\\{\\s*(?:" + any + String.raw`)\b|` : "";
  const size = new RegExp(String.raw`\b(height|width|blockSize|inlineSize):\s*(?:` + value + "`[^`]*%`)", "g");

  for (const match of code.matchAll(size)) {
    sizes.add(match[1] === "height" || match[1] === "blockSize" ? "height" : "width");
  }

  return sizes;
}

/** The sizes a component writes as a percentage of an inline style; see {@link percentSizesOf}. */
function percentSizes(file: string): Set<"height" | "width"> {
  return percentSizesOf(sources[file] ?? "");
}

describe("no screen draws its own chart", () => {
  const files = Object.keys(sources);

  it("NoOwnCharts_PercentSizes_AreFoundThroughANameOrACallToo", () => {
    const tick = "`";

    expect(percentSizesOf(`<i style={{ width: ${tick}\${share * 100}%${tick} }} />`)).toEqual(new Set(["width"]));
    expect(percentSizesOf(`const percent = ${tick}\${share}%${tick};\n<i style={{ width: percent }} />`)).toEqual(
      new Set(["width"]),
    );
    expect(
      percentSizesOf(`const at = (value: number) => ${tick}\${value}%${tick};\n<b style={{ height: at(3) }} />`),
    ).toEqual(new Set(["height"]));
    expect(
      percentSizesOf(
        `const at = (v) => ${tick}\${v}%${tick};\n<i style={{ width: ${tick}calc(\${at(2)} - 1px)${tick} }} />`,
      ),
    ).toEqual(new Set(["width"]));
    expect(percentSizesOf(`const wide = ${tick}\${size}px${tick};\n<i style={{ width: wide }} />`)).toEqual(new Set());
  });

  it("NoOwnCharts_EveryDrawingOutsideTheInstruments_IsAllowedByNameWithItsReason", () => {
    const drawing = files.filter(draws).filter((file) => !(file in notCharts));

    expect(drawing, "Draw charts with ui/instruments (docs/guides/instruments.md), or allow a picture here").toEqual(
      [],
    );
  });

  it("NoOwnCharts_AllowList_NamesOnlyFilesThatStillDraw", () => {
    const stale = Object.keys(notCharts).filter((file) => !files.includes(file) || !draws(file));

    expect(stale, "Remove these from the list: they no longer draw").toEqual([]);
  });

  it("NoOwnCharts_BarsOfHtml_RiseNowhereAndEveryPercentageWidthIsAMeterNamedWithItsReason", () => {
    const rising = files.filter((file) => percentSizes(file).has("height"));
    const widths = files.filter((file) => percentSizes(file).has("width") && !(file in meters));

    expect(rising, "Draw bars over time with TimeChart, or by category with RankedBars").toEqual([]);
    expect(widths, "Draw bar charts with ui/instruments, or name a meter here with its reason").toEqual([]);
  });

  it("NoOwnCharts_Meters_NamesOnlyFilesThatStillSizeByPercentage", () => {
    const stale = Object.keys(meters).filter((file) => !files.includes(file) || !percentSizes(file).has("width"));

    expect(stale, "Remove these from the list: they no longer size by percentage").toEqual([]);
  });
});
