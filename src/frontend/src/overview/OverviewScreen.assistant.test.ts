import { describe, expect, it } from "vitest";

import type { HomeAlert, OverviewFigures } from "../api/types";
import { emptyLimits } from "../assistant/entry";
import { overviewAssistant, type OverviewPage } from "./OverviewScreen.assistant";
import { needsYou, overview } from "./testOverview";

/** All is well: every service healthy, every host reporting, errors steady, nothing failed. */
const calm: OverviewFigures = {
  services: { healthy: 6, total: 6, critical: 0, warning: 0, silent: 0, thing: null },
  hosts: { online: 7, known: 7, thing: null },
  databases: { servers: 4, databases: 26 },
  requests: { count: 1_240_000, change: 0.12 },
  errorRatio: { value: 0.0021, change: -0.0004, thing: null },
  openAlerts: { critical: 0, warning: 0, thing: null },
  jobs: { succeededRatio: 1, runs: 180, failed: 0, thing: null },
  availability: { ratio: 0.9995, change: 0, days: 30 },
};

/** The Overview's page with these figures and alerts, on Veyra's Simple board. */
function page(figures: Partial<OverviewFigures> = {}, alerts: HomeAlert[] = []): OverviewPage {
  return {
    environment: "production",
    overview: { ...overview, figures: { ...calm, ...figures } },
    alerts,
    tiles: ["figures", "needs", "activity", "applications", "infrastructure", "databases"],
    allowed: ["figures", "needs", "activity", "applications", "infrastructure", "databases"],
    mayCustomize: true,
  };
}

function alert(severity: HomeAlert["severity"], name = "payments-gateway"): HomeAlert {
  return {
    n: 1,
    id: `a-${name}`,
    block: `service:production/${name}`,
    service: name,
    kind: "service",
    name,
    part: null,
    environment: "production",
    rule: "error-rate",
    severity,
    value: 0.216,
    peak: 0.216,
    threshold: 0.05,
    windowSeconds: 300,
    since: "2026-11-09T07:00:00Z",
    resolvedAt: null,
  };
}

const read = (data: OverviewPage) => overviewAssistant.read(data, emptyLimits);

describe("overviewAssistant", () => {
  it("asks about the environment shown", () => {
    expect(overviewAssistant.question(page())).toBe("Is everything in production working, and what needs you?");
    expect(overviewAssistant.question({ ...page(), environment: null })).toBe(
      "Is everything working, and what needs you?",
    );
  });

  it("says nothing needs you when nothing is wrong", () => {
    const reading = read(page());

    expect(reading.verdict.tone).toBe("ok");
    expect(reading.verdict.headline).toBe("Everything is working.");
    expect(reading.figures.services).toMatchObject({ value: "6 of 6", tone: "ok" });
    expect(reading.figures.hosts?.tone).toBe("ok");
    expect(reading.figures.alerts).toMatchObject({ value: "0", tone: "ok" });
  });

  it("names the critical alert first, before any figure", () => {
    const reading = read(
      page({ services: { ...calm.services, healthy: 5, critical: 1, thing: "service:production:payments-gateway" } }, [
        alert("Warning", "checkout"),
        alert("Critical"),
      ]),
    );

    expect(reading.verdict.tone).toBe("bad");
    expect(reading.verdict.headline).toBe("Needs you now.");
    expect(reading.verdict.text).toContain("payments-gateway");
    expect(reading.parts.state).toContain("1 critical");
    expect(reading.figures.services?.says).toContain("payments-gateway");
  });

  it("counts the warnings when nothing is critical", () => {
    const reading = read(page({}, [alert("Warning", "checkout"), alert("Warning", "orders")]));

    expect(reading.verdict).toMatchObject({ tone: "warn", headline: "Working, 2 risks." });
  });

  it("leaves advice out of the verdict: it is never urgent", () => {
    expect(read(page({}, [alert("Advice")])).verdict.tone).toBe("ok");
  });

  it("points at a silent host when no alert is open", () => {
    const reading = read(page({ hosts: { online: 6, known: 7, thing: "host::branch-01" } }));

    expect(reading.figures.hosts).toMatchObject({ value: "6 of 7", tone: "warn" });
    expect(reading.figures.hosts?.says).toContain("branch-01");
    expect(reading.verdict).toMatchObject({ tone: "warn", headline: "Working, one thing to watch." });
  });

  it("calls a rising error rate bad and a steady one fine", () => {
    const rising = read(page({ errorRatio: { value: 0.03, change: 0.02, thing: "service:production:checkout" } }));
    const steady = read(page());

    expect(rising.figures.errors).toMatchObject({ value: "3%", tone: "bad" });
    expect(rising.figures.errors?.says).toContain("↑ 2 pp");
    expect(steady.figures.errors?.tone).toBe("ok");
  });

  it("says how many job runs failed", () => {
    const reading = read(page({ jobs: { succeededRatio: 0.972, runs: 180, failed: 5, thing: "job::sync" } }));

    expect(reading.figures.jobs).toMatchObject({ value: "97.2%", tone: "warn" });
    expect(reading.figures.jobs?.says).toContain("5 of 180");
  });

  it("says a tile the person took off can come back with Customize", () => {
    const reading = read({ ...page(), tiles: ["figures"] });

    // What needs you is the cards above the board (ADR 0081), never a tile to take off.
    expect(reading.parts.needs).toBe("Nothing is open, so there is no card.");
    expect(reading.parts.activity).toBe("Not on your board. In Advanced, Customize adds it.");
  });

  it("sends a person to an Admin for a tile their teams do not open, without Customize", () => {
    const reading = read({ ...page(), tiles: ["figures", "needs"], allowed: ["figures", "needs"] });

    expect(reading.parts.activity).toBe("Not on your board: your teams do not open it. Ask an Admin if you need it.");
  });

  it("does not offer Customize to a person kept to Simple", () => {
    const reading = read({ ...page(), tiles: ["figures"], mayCustomize: false });

    expect(reading.parts.activity).toBe("Not on your board.");
  });

  it("reads nothing while the figures are not read", () => {
    const reading = read({ ...page(), overview: { ...overview, figures: null } });

    expect(reading.figures).toEqual({});
    expect(reading.verdict.tone).toBe("ok");
  });

  it("says what Simple's one list holds: what needs you across every kind, and how many are fine (ADR 0082)", () => {
    const reading = read({ ...page(), tiles: ["needsYou"], allowed: ["needsYou"] });

    expect(overviewAssistant.parts.map((part) => part.id)).toContain("needsYou");
    expect(reading.parts.needsYou).toBe(
      "4 things need you, the worst payments-gateway: a row opens it, what is wrong opens how to fix it. 15 more are fine.",
    );
  });

  it("says nothing needs you on Simple's list when all is fine (ADR 0082)", () => {
    const reading = read({
      ...page(),
      overview: { ...overview, needsYou: { total: 0, items: [], fine: needsYou.fine } },
      tiles: ["needsYou"],
    });

    expect(reading.parts.needsYou).toBe("Nothing needs you: all 15 are fine.");
  });

  it("leaves the list to Simple and the tables to Advanced (ADR 0082)", () => {
    const reading = read(page());

    expect(reading.parts.needsYou).toBe(
      "Simple's board lists what needs you; Advanced lists every thing of each kind in its own table.",
    );
  });

  it("has a tag for every figure, the Simple four without Advanced", () => {
    const simple = overviewAssistant.figures.filter((figure) => !figure.advanced).map((figure) => figure.id);

    expect(simple).toEqual(["services", "hosts", "errors", "alerts"]);
  });
});
