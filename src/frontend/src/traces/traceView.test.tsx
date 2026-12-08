import { act, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router";
import { describe, expect, it } from "vitest";

import type { TraceSpan } from "../api/types";
import { hiddenMarker } from "../ui/hidden";
import {
  attributeHref,
  readZoom,
  routeOfSpan,
  serviceOfSpan,
  useTraceView,
  writeZoom,
  type TraceView,
} from "./traceView";

/** A server span of `checkout` with the attributes given. */
function serverSpan(attributes: Record<string, string>, kind: TraceSpan["kind"] = "Server"): TraceSpan {
  return {
    spanId: "s1",
    parentSpanId: null,
    name: "POST /orders",
    kind,
    start: "2026-11-10T11:00:00.000Z",
    durationMs: 10,
    service: "checkout",
    environment: "production",
    attributes,
  } as unknown as TraceSpan;
}

const trace = { start: Date.parse("2026-11-10T11:00:00.000Z"), end: Date.parse("2026-11-10T11:00:02.000Z") };

describe("writeZoom and readZoom", () => {
  it("writeZoom_Window_WritesBothSharesShort", () => {
    expect(writeZoom({ from: 0.25, to: 0.123456 + 0.5 })).toBe("0.25~0.6235");
  });

  it("readZoom_WrittenWindow_ReadsItBack", () => {
    expect(readZoom(writeZoom({ from: 0.1, to: 0.9 }))).toEqual({ from: 0.1, to: 0.9 });
  });

  it.each([null, "", "0.5", "0.9~0.1", "-1~0.5", "0~2", "a~b", "0.1~0.2~0.3"])(
    "readZoom_NotAWindow_IsTheWholeTrace (%s)",
    (value) => {
      expect(readZoom(value)).toBeNull();
    },
  );
});

describe("attributeHref", () => {
  it("attributeHref_RangeInTheAddress_FindsTracesWithTheValueInThatRange", () => {
    const href = attributeHref("http.route", "/orders/{id}", new URLSearchParams("range=6h&span=s1"), trace) ?? "";
    const [path, query] = href.split("?");

    expect(path).toBe("/explore/traces");
    expect(new URLSearchParams(query).get("q")).toBe("http.route:/orders/{id}");
    expect(new URLSearchParams(query).get("range")).toBe("6h");
    expect(query).not.toContain("span=");
  });

  it("attributeHref_NoRange_FindsTracesInTheHoursAroundTheTrace", () => {
    const href = attributeHref("user.id", "42", new URLSearchParams("at=x"), trace) ?? "";
    const query = new URLSearchParams(href.split("?")[1]);

    expect(query.get("q")).toBe("user.id:42");
    expect(query.get("from")).toBe("2026-11-10T10:00:00.000Z");
    expect(query.get("to")).toBe("2026-11-10T12:00:02.000Z");
  });

  it("attributeHref_HiddenValue_LeadsNowhere", () => {
    // Searching for the words that stand in for a hidden value would find nothing it means (ADR 0047).
    expect(attributeHref("url.query", hiddenMarker, new URLSearchParams("range=1h"), trace)).toBeNull();
  });
});

describe("routeOfSpan", () => {
  it("routeOfSpan_ServerSpanWithARoute_OpensTheRoutesPage", () => {
    const span = serverSpan({ "http.route": "/orders", "http.request.method": "POST" });

    expect(routeOfSpan(span, new URLSearchParams("range=1h"))).toBe(
      "/services/checkout/routes/POST%20%2Forders?range=1h&environment=production",
    );
  });

  it("routeOfSpan_OldMethodAttribute_IsReadToo", () => {
    const span = serverSpan({ "http.route": "/orders", "http.method": "GET" });

    expect(routeOfSpan(span, new URLSearchParams())).toBe(
      "/services/checkout/routes/GET%20%2Forders?environment=production",
    );
  });

  it("routeOfSpan_ClientSpanOrNoRoute_HasNone", () => {
    expect(routeOfSpan(serverSpan({ "http.route": "/orders" }, "Client"), new URLSearchParams())).toBeNull();
    expect(routeOfSpan(serverSpan({}), new URLSearchParams())).toBeNull();
  });
});

describe("serviceOfSpan", () => {
  it("serviceOfSpan_Span_OpensItsServiceInItsEnvironmentAndTheRange", () => {
    expect(serviceOfSpan(serverSpan({}), new URLSearchParams("range=1h&span=s1"))).toBe(
      "/services/checkout?range=1h&environment=production",
    );
  });
});

describe("useTraceView", () => {
  /** Shows the view's span and zoom, and keeps its setters for the test. */
  function Probe({ into }: { into: { view?: TraceView } }) {
    const view = useTraceView();
    const location = useLocation();

    into.view = view;

    return <output data-testid="address">{location.search}</output>;
  }

  it("useTraceView_Changes_AreKeptInTheAddress", () => {
    const into: { view?: TraceView } = {};

    render(
      <MemoryRouter initialEntries={["/traces/abc?range=1h&zoom=0.2~0.6"]}>
        <Probe into={into} />
      </MemoryRouter>,
    );

    expect(into.view?.zoom).toEqual({ from: 0.2, to: 0.6 });
    expect(into.view?.span).toBeNull();

    act(() => into.view?.setSpan("s9"));
    act(() => into.view?.setZoom(null));

    const address = new URLSearchParams(screen.getByTestId("address").textContent ?? "");
    expect(address.get("span")).toBe("s9");
    expect(address.has("zoom")).toBe(false);
    expect(address.get("range")).toBe("1h");

    act(() => into.view?.setSpan(null));

    expect(into.view?.span).toBe("");
  });
});
