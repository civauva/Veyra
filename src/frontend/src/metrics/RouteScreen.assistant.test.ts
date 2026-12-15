import { describe, expect, it } from "vitest";

import type { RouteRow } from "../api/client";
import { readRoute, routeAssistant, type RoutePage } from "./RouteScreen.assistant";
import { routeFigures } from "./testRoutes";

/** `POST /orders` of `checkout`, its row changed as given. */
function page(row: Partial<RouteRow>): RoutePage {
  return {
    service: "checkout",
    route: "POST /orders",
    figures: { ...routeFigures, row: { ...routeFigures.row, ...row } },
  };
}

describe("a route's reading", () => {
  it("asks to act from 1% of answers failing and starts at the figures", () => {
    const reading = readRoute(page({ errorRatio: 0.02 }));

    expect(reading.verdict).toMatchObject({ headline: "2% errors.", tone: "bad" });
    expect(reading.start).toBe("figures");
  });

  it("asks for care when its p95 is half as slow again as usual", () => {
    const reading = readRoute(page({ errorRatio: 0, p95Ms: 900, usualP95Ms: 400 }));

    expect(reading.verdict).toMatchObject({ headline: "Slower than usual.", tone: "warn" });
    expect(reading.start).toBe("figures");
  });

  it("reads a route answering as usual as fine", () => {
    const reading = readRoute(page({ errorRatio: 0.001, p95Ms: 420, usualP95Ms: 400 }));

    expect(reading.verdict).toMatchObject({ headline: "Answers as usual.", tone: "ok" });
    expect(reading.start).toBeUndefined();
  });

  it("asks its question about the route and its service", () => {
    expect(routeAssistant.question?.(page({}))).toBe("Is POST /orders of checkout answering as usual?");
  });

  it("says the figures open the route's traces in Simple", () => {
    expect(routeAssistant.parts.find((part) => part.id === "figures")?.says).toContain(
      "In Simple each opens the route's traces",
    );
  });
});
