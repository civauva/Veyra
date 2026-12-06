import { describe, expect, it } from "vitest";

import { describeUserAgent, groupAttributes, queryParameters } from "./spanAttributes";

describe("groupAttributes", () => {
  it("groupAttributes_KnownNamespaces_GroupInAFixedOrderWithShortNames", () => {
    const groups = groupAttributes({
      "server.address": "api.example.com",
      "http.route": "api/v1/orders",
      "user_agent.original": "curl/8.4.0",
      "db.system.name": "mssql",
      "thread.id": "12",
      "custom.flag": "yes",
      "http.request.method": "POST",
    });

    expect(groups.map((group) => group.label)).toEqual([
      "Request",
      "Database",
      "Client",
      "Server and network",
      "Code",
      "Other",
    ]);
    expect(groups[0]?.entries.map((entry) => entry.label)).toEqual(["request.method", "route"]);
    expect(groups.map((group) => group.open)).toEqual([true, true, true, false, false, false]);
  });

  it("groupAttributes_ErrorType_IsAnErrorNotAnException", () => {
    // OpenTelemetry sets error.type to the status code of any failed call, such as 400; only exception.* is an
    // exception (VEY-177).
    const groups = groupAttributes({
      "error.type": "400",
      "exception.type": "System.TimeoutException",
      "http.response.status_code": "400",
    });

    expect(groups.map((group) => group.label)).toEqual(["Request", "Exception", "Error"]);
    expect(groups.find((group) => group.label === "Exception")?.entries.map((entry) => entry.key)).toEqual([
      "exception.type",
    ]);
    expect(groups.find((group) => group.label === "Error")?.entries.map((entry) => [entry.label, entry.value])).toEqual(
      [["type", "400"]],
    );
  });

  it("groupAttributes_LongValue_GetsALineOfItsOwn", () => {
    const [request] = groupAttributes({
      "http.route": "api/v1/Logistik/DeploymentWeek/DeploymentCalendarExportAll",
      "http.request.method": "POST",
    });

    expect(request?.entries.find((entry) => entry.key === "http.route")?.long).toBe(true);
    expect(request?.entries.find((entry) => entry.key === "http.request.method")?.long).toBe(false);
  });

  it("groupAttributes_PathEqualToRoute_SaysSoInsteadOfRepeatingIt", () => {
    const [request] = groupAttributes({ "http.route": "api/v1/orders/{id}", "url.path": "/api/v1/orders/{id}" });

    expect(request?.entries.find((entry) => entry.key === "url.path")?.sameAs).toBe("route");
  });

  it("groupAttributes_QueryAndUserAgent_AreTakenApart", () => {
    const [request, client] = groupAttributes({
      "url.query": "fromWeek=Redacted&format=xlsx",
      "user_agent.original":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    });

    expect(request?.entries[0]?.parameters).toEqual([
      ["fromWeek", "Redacted"],
      ["format", "xlsx"],
    ]);
    expect(client?.entries[0]?.reading).toBe("Chrome 131 on Windows");
  });
});

describe("queryParameters", () => {
  it("queryParameters_EncodedOrBare_ReadsEachPair", () => {
    expect(queryParameters("?a=1&b=two%20words&flag&c=")).toEqual([
      ["a", "1"],
      ["b", "two words"],
      ["flag", ""],
      ["c", ""],
    ]);
    expect(queryParameters("bad=%E0%A4%A")).toEqual([["bad", "%E0%A4%A"]]);
  });
});

describe("describeUserAgent", () => {
  it.each([
    [
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.2903.70",
      "Edge 131 on Windows",
    ],
    [
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15",
      "Safari 17 on macOS",
    ],
    ["Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0", "Firefox 133 on Linux"],
    [
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
      "Safari 17 on iOS",
    ],
    [
      "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
      "Chrome 131 on Android",
    ],
    ["curl/8.4.0", "curl 8.4.0"],
    ["okhttp/4.12.0", "okhttp 4.12.0"],
  ])("describeUserAgent_%s", (agent, expected) => {
    expect(describeUserAgent(agent)).toBe(expected);
  });

  it("describeUserAgent_Unreadable_IsNull", () => {
    expect(describeUserAgent("Redacted")).toBeNull();
  });
});
