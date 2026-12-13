import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";

import { expectNoDeadMarks } from "../ui/instruments";

import type { NPlusOneFinding, NPlusOneFindings } from "../api/types";
import { NPlusOneFindingsPanel, stateOf } from "./NPlusOneFindingsPanel";

const now = new Date("2026-11-30T12:00:00.000Z");

/** GET /orders still loads each customer one by one; /cart did, until a fix this morning. */
const orders: NPlusOneFinding = {
  environment: "production",
  service: "shop-api",
  method: "GET",
  route: "/orders",
  statement: "SELECT customers",
  firstSeen: "2026-11-29T14:00:00.000Z",
  lastSeen: "2026-11-30T11:55:00.000Z",
  mostCalls: 24,
  latestCalls: 12,
  reads: 260,
  goneAt: null,
  cameBackAt: null,
};

const cart: NPlusOneFinding = {
  ...orders,
  route: "/cart",
  statement: "SELECT cart_items",
  mostCalls: 40,
  latestCalls: 40,
  lastSeen: "2026-11-30T09:00:00.000Z",
  goneAt: "2026-11-30T09:05:00.000Z",
};

function show(findings: NPlusOneFindings | null, error: string | null = null) {
  render(
    <MemoryRouter initialEntries={["/services/shop-api?range=1h&environment=staging"]}>
      <NPlusOneFindingsPanel service="shop-api" findings={findings} error={error} now={now} />
    </MemoryRouter>,
  );
}

describe("NPlusOneFindingsPanel", () => {
  it("lists each finding with its figures and state, and opens the route's own page", () => {
    show({ kept: true, findings: [orders, cart] });

    const [, still, gone] = within(screen.getByRole("table")).getAllByRole("row");
    expect(still).toBeDefined();
    expect(gone).toBeDefined();
    const rows = [still as HTMLElement, gone as HTMLElement];
    expect(rows[0]).toHaveTextContent("GET /orders");
    expect(rows[0]).toHaveTextContent("SELECT customers");
    expect(rows[0]).toHaveTextContent("24 · latest 12");
    expect(rows[0]).toHaveTextContent("Still found");
    expect(rows[1]).toHaveTextContent(/Gone since/);

    // A finding opens its route, an item of the service's Routes area (ADR 0058), where its requests show the calls,
    // around when it was last seen and in its own environment.
    const link = within(still as HTMLElement).getByRole("link", { name: /GET \/orders/ });
    const [path, query = ""] = (link.getAttribute("href") ?? "").split("?");
    const kept = new URLSearchParams(query);
    expect(path).toBe("/services/shop-api/routes/GET%20%2Forders");
    expect([kept.get("from"), kept.get("to"), kept.get("environment"), kept.has("range")]).toEqual([
      "2026-11-30T11:40:00.000Z",
      "2026-11-30T11:56:00.000Z",
      "production",
      false,
    ]);
    expectNoDeadMarks(document.body);
  });

  it("puts the route and its environment on one line and the statement under it (VEY-241)", () => {
    show({ kept: true, findings: [orders] });

    const what = document.querySelector(".n-plus-one-what") as HTMLElement;
    const line = what.querySelector(".n-plus-one-route") as HTMLElement;
    expect(line).toHaveTextContent("GET /orders");
    expect(line.querySelector(".n-plus-one-env")).toHaveTextContent("production");
    expect(line).not.toHaveTextContent("SELECT customers");
    expect(what.querySelector(":scope > .n-plus-one-statement, :scope > * > .n-plus-one-statement")).toHaveTextContent(
      "SELECT customers",
    );
  });

  it("says where to turn the findings on when they are not kept", () => {
    show({ kept: false, findings: [] });

    expect(screen.getByText(/Findings are not kept/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Settings" })).toHaveAttribute("href", "/settings?section=Rules");
  });

  it("says when nothing was found", () => {
    show({ kept: true, findings: [] });
    expect(screen.getByText("No N+1 was found in this range.")).toBeInTheDocument();
  });

  it("says while it reads", () => {
    show(null);
    expect(screen.getByText("Reading the findings…")).toBeInTheDocument();
  });

  it("says what went wrong", () => {
    show(null, "Bad gateway");
    expect(screen.getByText("Could not read the findings: Bad gateway")).toBeInTheDocument();
  });

  it("names a finding that came back", () => {
    expect(stateOf({ ...orders, cameBackAt: "2026-11-30T10:00:00.000Z" }, now)).toMatch(/^Back since /);
  });
});
