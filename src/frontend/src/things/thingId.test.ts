import { describe, expect, it } from "vitest";

import { readThingId, thingAddress, thingLabel, thingPath } from "./thingId";

describe("thing ids", () => {
  it("readThingId_KindEnvironmentAndName_ReadsAllThree", () => {
    expect(readThingId("database:production:microsoft.sql_server sql-01")).toEqual({
      kind: "database",
      environment: "production",
      name: "microsoft.sql_server sql-01",
    });
  });

  it("readThingId_NameWithColons_KeepsThemInTheName", () => {
    expect(readThingId("service::api:v2")).toEqual({ kind: "service", environment: "", name: "api:v2" });
  });

  it("readThingId_UnknownKindOrNoName_IsNull", () => {
    expect(readThingId("queue:production:orders")).toBeNull();
    expect(readThingId("service:production:")).toBeNull();
    expect(readThingId("service")).toBeNull();
  });

  it("thingPath_EachKind_LeadsToItsPage", () => {
    expect(thingPath({ kind: "service", environment: "production", name: "Orders.API" })).toBe("/services/Orders.API");
    expect(thingPath({ kind: "host", environment: "", name: "web 01" })).toBe("/hosts/web%2001");
    expect(thingPath({ kind: "database", environment: "", name: "microsoft.sql_server sql-01" })).toBe(
      "/databases/microsoft.sql_server/sql-01",
    );
    expect(thingPath({ kind: "container", environment: "", name: "shop-api" })).toBe("/containers?search=shop-api");
    expect(thingPath({ kind: "container", environment: "", name: "web-01/shop-api" })).toBe(
      "/containers/web-01/shop-api",
    );
    expect(thingPath({ kind: "job", environment: "", name: "am9i" })).toBe("/jobs/am9i");
    expect(thingPath({ kind: "check", environment: "", name: "0195a000" })).toBe("/checks/0195a000");
  });

  it("thingAddress_ServiceOfAnEnvironment_NamesTheEnvironment", () => {
    expect(thingAddress({ kind: "service", environment: "staging", name: "orders" })).toBe(
      "/services/orders?environment=staging",
    );
    expect(thingAddress({ kind: "service", environment: "", name: "orders" })).toBe("/services/orders");
    expect(thingAddress({ kind: "service", environment: "staging", name: "orders" }, "routes")).toBe(
      "/services/orders/routes?environment=staging",
    );
    expect(thingAddress({ kind: "host", environment: "", name: "web-01" })).toBe("/hosts/web-01");
    expect(thingAddress({ kind: "job", environment: "production", name: "job-1" })).toBe("/jobs/job-1");
  });

  it("thingLabel_Database_SaysItsEngine", () => {
    expect(thingLabel({ kind: "database", environment: "", name: "microsoft.sql_server sql-01" })).toBe(
      "SQL Server sql-01",
    );
    expect(thingLabel({ kind: "service", environment: "", name: "Orders.API" })).toBe("Orders.API");
  });
});
