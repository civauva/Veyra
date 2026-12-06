import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useParams } from "react-router";
import { describe, expect, it } from "vitest";

import { readRouteKey, routeKey, routePagePath, routePath, routesPick, serverSort } from "./routeAddress";

describe("routeKey", () => {
  it("routeKey_MethodAndTemplate_JoinsThemWithASpace", () => {
    expect(routeKey({ method: "POST", route: "/orders" })).toBe("POST /orders");
  });

  it("routeKey_NoMethod_IsTheTemplateAlone", () => {
    expect(routeKey({ method: null, route: "(none)" })).toBe("(none)");
  });
});

describe("readRouteKey", () => {
  it("readRouteKey_KeyWithAMethod_ReadsTheMethodAndTemplate", () => {
    expect(readRouteKey("GET /orders/{id}")).toEqual({ method: "GET", route: "/orders/{id}" });
  });

  it("readRouteKey_OtherMethod_ReadsIt", () => {
    // The conventions name a method they do not know _OTHER.
    expect(readRouteKey("_OTHER /orders")).toEqual({ method: "_OTHER", route: "/orders" });
  });

  it("readRouteKey_KeyWithoutAMethod_ReadsTheTemplateAlone", () => {
    expect(readRouteKey("/health")).toEqual({ method: null, route: "/health" });
    expect(readRouteKey("(none)")).toEqual({ method: null, route: "(none)" });
  });
});

describe("routePath", () => {
  it("routePath_MethodRouteAndSearch_IsTheRoutesPageAddress", () => {
    expect(routePath("orders-api", "POST", "/orders", "range=1h")).toBe(
      "/services/orders-api/routes/POST%20%2Forders?range=1h",
    );
  });

  it("routePath_NoMethodNoSearch_IsThePathAlone", () => {
    expect(routePath("orders-api", null, "/health")).toBe("/services/orders-api/routes/%2Fhealth");
  });
});

describe("routePagePath", () => {
  it("routePagePath_Route_EncodesTheKeyAsOnePieceOfThePath", () => {
    expect(routePagePath("orders-api", { method: "POST", route: "/orders" })).toBe(
      "/services/orders-api/routes/POST%20%2Forders",
    );
  });

  it("routePagePath_TheRouteRegistryPath_ReadsTheRouteBack", () => {
    function Read() {
      const { service = "", route = "" } = useParams();
      const name = readRouteKey(route);

      return <p>{`${service}|${name.method ?? ""}|${name.route}`}</p>;
    }

    render(
      <MemoryRouter initialEntries={[routePagePath("orders api", { method: "GET", route: "/orders/{id}" })]}>
        <Routes>
          <Route path="/services/:service/:area?" element={<p>area</p>} />
          <Route path="/services/:service/routes/:route" element={<Read />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByText("orders api|GET|/orders/{id}")).toBeTruthy();
  });
});

describe("serverSort", () => {
  it("serverSort_Descending_PutsAMinusInFront", () => {
    expect(serverSort({ key: "p95", direction: "desc" })).toBe("-p95");
  });

  it("serverSort_Ascending_IsTheKeyAlone", () => {
    expect(serverSort({ key: "route", direction: "asc" })).toBe("route");
  });

  it("serverSort_UnknownColumn_LeavesTheServersDefault", () => {
    expect(serverSort({ key: "colour", direction: "desc" })).toBeUndefined();
    expect(serverSort({ key: "line", direction: "asc" })).toBeUndefined();
  });

  it("serverSort_None_LeavesTheServersDefault", () => {
    expect(serverSort(null)).toBeUndefined();
  });
});

describe("routesPick", () => {
  const from = "2026-11-10T11:00:00.000Z";
  const to = "2026-11-10T11:15:00.000Z";

  it("routesPick_Cells_WritesAndReadsTheRows", () => {
    const pick = { from, to, rows: ["7", "8"] };

    expect(routesPick.read(routesPick.write(pick))).toEqual(pick);
  });

  it("routesPick_WindowAlone_ReadsWithNoRows", () => {
    expect(routesPick.write({ from, to, rows: [] })).toBe(`${from}~${to}`);
    expect(routesPick.read(`${from}~${to}`)).toEqual({ from, to, rows: [] });
  });

  it("routesPick_EditedValue_ReadsAsNone", () => {
    expect(routesPick.read("yesterday")).toBeNull();
    expect(routesPick.read(`${to}~${from}`)).toBeNull();
    expect(routesPick.read(`${from}~${to}~1~2`)).toBeNull();
    expect(routesPick.read(`${from}~${to}~%E0`)).toBeNull();
  });
});
