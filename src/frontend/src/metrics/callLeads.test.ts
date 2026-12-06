import { describe, expect, it } from "vitest";

import { hiddenMarker } from "../ui/hidden";
import { exploreTraces, hostLead, statementKey, statementLead } from "./callLeads";

const orders = { method: "POST", route: "/orders" };

/** The query of an address. */
function queryOf(href: string): URLSearchParams {
  return new URLSearchParams(href.split("?")[1] ?? "");
}

describe("exploreTraces", () => {
  it("exploreTraces_Route_KeepsToTheServiceAndRouteInTheRangeAndEnvironment", () => {
    const href = exploreTraces(
      { service: "checkout", route: orders },
      new URLSearchParams("range=6h&environment=prod"),
    );
    const query = queryOf(href);

    expect(href.startsWith("/explore/traces?")).toBe(true);
    expect(query.getAll("service")).toEqual(["checkout"]);
    expect(query.getAll("attribute")).toEqual(["http.route:/orders"]);
    expect(query.get("range")).toBe("6h");
    expect(query.get("environment")).toBe("prod");
  });

  it("exploreTraces_Box_TakesItsWindowForTheRangeAndItsDurations", () => {
    const box = { from: "2026-11-10T11:00:00.000Z", to: "2026-11-10T11:10:00.000Z", low: 1000, high: 3_600_000 };
    const query = queryOf(exploreTraces({ service: "checkout", route: orders, box }, new URLSearchParams("range=1h")));

    expect(query.has("range")).toBe(false);
    expect([query.get("from"), query.get("to"), query.get("min"), query.has("max")]).toEqual([
      box.from,
      box.to,
      "1000",
      false,
    ]);
  });
});

describe("statementKey", () => {
  it("statementKey_ServerSaid_TakesItsWord", () => {
    expect(statementKey("SELECT * FROM x", true)).toBe("db.query.summary");
    expect(statementKey("SELECT orders", false)).toBe("db.query.text");
  });

  it("statementKey_NoWord_TakesAShortNameForASummary", () => {
    expect(statementKey("SELECT orders")).toBe("db.query.summary");
    expect(statementKey("SELECT * FROM orders WHERE id = $1")).toBe("db.query.text");
  });
});

describe("statementLead", () => {
  it("statementLead_Statement_FindsTheRoutesRequestsThatRanIt", () => {
    const lead = statementLead("checkout", orders, "SELECT invoices", true, new URLSearchParams("range=1h"));

    expect(lead && "href" in lead ? queryOf(lead.href).getAll("attribute") : null).toEqual([
      "http.route:/orders",
      "db.query.summary:SELECT invoices",
    ]);
  });

  it("statementLead_HiddenText_LeadsNowhere", () => {
    expect(statementLead("checkout", orders, hiddenMarker, false, new URLSearchParams())).toBeNull();
  });
});

describe("hostLead", () => {
  it("hostLead_Watched_OpensTheHostsPage", () => {
    expect(hostLead("checkout", orders, "web-01", true, new URLSearchParams("range=1h"))).toMatchObject({
      href: "/hosts/web-01?range=1h",
    });
  });

  it("hostLead_Outside_FindsTheRequestsThatCalledIt", () => {
    const lead = hostLead("checkout", orders, "psp.example.com", false, new URLSearchParams());

    expect("href" in lead ? queryOf(lead.href).getAll("attribute") : null).toEqual([
      "http.route:/orders",
      "server.address:psp.example.com",
    ]);
  });
});
