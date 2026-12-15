import { describe, expect, it } from "vitest";

import type { AlertLimit, AlertListItem, ServiceMetrics } from "../api/types";
import { Limits } from "../assistant/entry";
import { serviceAssistant, type ServicePage } from "./ServiceScreen.assistant";

function rule(name: string, warning: number, critical: number, patch: Partial<AlertLimit> = {}): AlertLimit {
  return {
    rule: name,
    advice: null,
    warning,
    critical,
    windowMinutes: 5,
    lowerIsWorse: false,
    enabled: true,
    ignored: false,
    ...patch,
  };
}

/** The limits as an installation has them by default: errors as a share, latency in seconds. */
const limits = new Limits([rule("error-rate", 0.01, 0.05), rule("latency-p95", 1, 3)]);

/** A service whose card figures are as given. */
function page(
  figures: { rate?: number | null; p95?: number | null; errors?: number | null } = {},
  alerts: AlertListItem[] = [],
): ServicePage {
  const metrics: ServiceMetrics = {
    card: {
      name: "checkout-api",
      environment: "production",
      runtime: ".NET",
      instances: 2,
      lastSeen: "2026-12-08T08:00:00Z",
      requestsPerSecond: figures.rate === undefined ? 12 : figures.rate,
      p95Seconds: figures.p95 === undefined ? 0.18 : figures.p95,
      serverErrorRatio: figures.errors === undefined ? 0.002 : figures.errors,
      cpuRatio: 0.3,
      memoryBytes: 512 * 1024 * 1024,
      latency: { label: "p95", latest: 0.18, points: [] },
    },
    range: "1h" as ServiceMetrics["range"],
    from: "2026-12-08T07:00:00Z",
    to: "2026-12-08T08:00:00Z",
    bucketSeconds: 60,
    instanceNames: ["checkout-1", "checkout-2"],
    latency: [],
    requests: [],
    routes: [],
    slowestRoutes: [],
    resources: [],
    runtime: [],
  };

  return { service: "checkout-api", metrics, alerts };
}

function alert(severity: "Warning" | "Critical" | "Advice"): AlertListItem {
  return {
    id: "a1",
    rule: "error-rate",
    environment: "production",
    block: { kind: "service", name: "checkout-api", part: null, id: "service:production:checkout-api" },
    severity,
    worst: severity,
    value: 0.08,
    peak: 0.08,
    peakAt: null,
    threshold: 0.05,
    windowSeconds: 300,
    openedAt: "2026-12-08T07:40:00Z",
    updatedAt: "2026-12-08T08:00:00Z",
    resolvedAt: null,
  } as AlertListItem;
}

const read = (data: ServicePage, with_ = limits) => serviceAssistant.read(data, with_);

describe("the service's Assistant entry", () => {
  it("asks whether the service answers well and says what it is", () => {
    const data = page();

    expect(serviceAssistant.route).toBe("service");
    expect(serviceAssistant.question(data)).toBe("Is checkout-api answering well?");
    expect(serviceAssistant.about(data)).toBe("A .NET service in production, on 2 instances.");
  });

  it("says it answers well when every figure is within its limit and nothing is open", () => {
    const reading = read(page());

    expect(reading.verdict.tone).toBe("ok");
    expect(reading.verdict.headline).toBe("Answering well.");
    expect(reading.figures.latency?.tone).toBe("ok");
    expect(reading.figures.latency?.says).toContain("1 s");
    expect(reading.figures.errors?.tone).toBe("ok");
    expect(reading.figures.errors?.says).toContain("1%");
  });

  it("judges 5xx answers on the tile's own scale, not the error-rate rule, which counts error logs", () => {
    const failing = read(page({ errors: 0.01 }));

    expect(read(page({ errors: 0.009 })).figures.errors?.tone).toBe("ok");
    expect(failing.figures.errors?.tone).toBe("bad");
    expect(failing.figures.errors?.says).toContain("1%");
    expect(failing.figures.errors?.says).toContain("logs");
    expect(failing.figures.errors?.says).not.toContain("5%");
    expect(read(page({ errors: 0.2 }), new Limits()).figures.errors?.tone).toBe("bad");
  });

  it("does not promise a latency alert from a few slow requests", () => {
    expect(read(page({ p95: 1.5 })).figures.latency?.says).toContain("enough requests");
  });

  it("judges latency in seconds, at and past each level", () => {
    expect(read(page({ p95: 0.999 })).figures.latency?.tone).toBe("ok");
    expect(read(page({ p95: 1 })).figures.latency?.tone).toBe("warn");
    expect(read(page({ p95: 3.2 })).figures.latency?.tone).toBe("bad");
  });

  it("names the worst figure when nothing is open but a figure is past its limit", () => {
    const reading = read(page({ errors: 0.07 }));

    expect(reading.verdict.tone).toBe("bad");
    expect(reading.verdict.headline).toBe("Close to a limit.");
    expect(reading.verdict.text).toBe(reading.figures.errors?.says);
  });

  it("puts an open critical alert before any figure", () => {
    const reading = read(page({}, [alert("Critical")]));

    expect(reading.verdict.tone).toBe("bad");
    expect(reading.verdict.headline).toBe("Needs you now.");
    expect(reading.parts.state).toContain("One open alert");
  });

  it("counts open warnings as risks", () => {
    const reading = read(page({}, [alert("Warning"), alert("Warning")]));

    expect(reading.verdict.tone).toBe("warn");
    expect(reading.verdict.headline).toBe("Answering, 2 risks.");
  });

  it("says a quiet service has nothing to judge rather than calling it well", () => {
    const reading = read(page({ rate: 0, p95: null, errors: null }));

    expect(reading.verdict.tone).toBe("none");
    expect(reading.verdict.headline).toBe("Quiet.");
  });

  it("says an ignored latency rule alerts on nothing", () => {
    const ignored = new Limits([rule("latency-p95", 1, 3, { ignored: true })]);

    expect(read(page({ p95: 5 }), ignored).figures.latency?.says).toContain("ignored here");
  });

  it("never calls the service well when a figure could not be judged", () => {
    const reading = read(page(), new Limits());

    expect(reading.verdict.tone).not.toBe("ok");
    expect(reading.verdict.text).not.toContain("Nothing needs you");
  });

  it("leaves advice out of the open alerts and names it apart", () => {
    const reading = read(page({}, [alert("Advice")]));

    expect(reading.verdict.headline).toBe("Answering well.");
    expect(reading.parts.state).not.toContain("open alert:");
    expect(reading.parts.state).toContain("advice");
    expect(read(page({ rate: 0, p95: null, errors: null }, [alert("Advice")])).verdict.headline).toBe("Quiet.");
  });

  it("names a warning, not an advice, as the worst", () => {
    const advice = { ...alert("Advice"), rule: "n-plus-one" } as AlertListItem;

    expect(read(page({}, [advice, alert("Warning")])).verdict.text).toContain("error");
  });

  it("keeps Simple to at most four figures and marks the rest Advanced", () => {
    const simple = serviceAssistant.figures.filter((figure) => !figure.advanced);

    expect(simple.map((figure) => figure.id)).toEqual(["requests", "latency", "errors"]);
    expect(serviceAssistant.figures.filter((figure) => figure.advanced).map((figure) => figure.id)).toEqual([
      "cpu",
      "memory",
    ]);
  });

  it("says Simple offers the short areas, and that a browser app's vitals take the figures' place", () => {
    const says = (id: string) => serviceAssistant.parts.find((part) => part.id === id)?.says;

    expect(says("areas")).toContain("logs are in Advanced");
    expect(says("areas")).toContain("a browser app adds Clicks");
    expect(says("figures")).toContain("Web Vitals in their place in Simple");
  });
});
