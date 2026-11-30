import { describe, expect, it } from "vitest";

import { groupAttributes } from "./attributeGroups";

const traceId = "30fc0e94f07c9fcb54aad3518064d2ee";
const spanId = "04052b83ad820bae";

/** A record as the ASP.NET Core logger and an error middleware write it. */
const record = {
  body: "An unexpected fault happened. Either try again later. [GET api/v1/Settings/{id} | Fehler-ID 30fc]",
  traceId,
  spanId,
  attributes: {
    Route: "api/v1/Settings/{id}",
    SpanId: spanId,
    ErrorId: traceId,
    Message: "An unexpected fault happened. Either try again later.",
    TraceId: traceId,
    ParentId: "0000000000000000",
    "error.id": traceId,
    "url.path": "/api/v1/Settings/-1",
    RequestId: "0HNQECOUG7QNQ:00000001",
    HttpMethod: "GET",
    "http.route": "api/v1/Settings/{id}",
    RequestPath: "/api/v1/Settings/-1",
    CodeFunction: "SettingsController.GetSetting",
    ConnectionId: "0HNQECOUG7QNQ",
    "error.reason": "UnauthorizedAccessException: You do not have access",
    commandText: "SELECT 1",
    "enduser.id": "lena",
    tier: "gold",
  },
};

describe("groupAttributes", () => {
  it("groupAttributes_Simple_GroupsByWhatTheyDescribe", () => {
    const groups = groupAttributes(record, false);

    expect(groups.map((group) => group.name)).toEqual(["Error", "Request", "Database", "Code", "User", "Other"]);
    expect(groups.find((group) => group.name === "Database")?.rows.map((row) => row.keys)).toEqual([["commandText"]]);
    expect(groups.find((group) => group.name === "Other")?.rows.map((row) => row.keys)).toEqual([["tier"]]);
  });

  it("groupAttributes_Simple_MergesTheSameNameOrValueIntoOneRow", () => {
    const groups = groupAttributes(record, false);
    const request = groups.find((group) => group.name === "Request")?.rows ?? [];
    const error = groups.find((group) => group.name === "Error")?.rows ?? [];

    expect(request.find((row) => row.value === "api/v1/Settings/{id}")).toEqual({
      keys: ["http.route", "Route"],
      label: "Route",
      value: "api/v1/Settings/{id}",
    });
    expect(request.find((row) => row.value === "/api/v1/Settings/-1")?.keys).toEqual(["url.path", "RequestPath"]);
    expect(error.find((row) => row.value === traceId)?.keys).toEqual(["error.id", "ErrorId"]);
  });

  it("groupAttributes_Simple_LeavesOutWhatTheRecordAlreadyShows", () => {
    const keys = groupAttributes(record, false).flatMap((group) => group.rows.flatMap((row) => row.keys));

    expect(keys).not.toContain("TraceId");
    expect(keys).not.toContain("SpanId");
    expect(keys).not.toContain("ParentId");
    expect(keys).not.toContain("Message");
  });

  it("groupAttributes_Advanced_ShowsEveryKey", () => {
    const keys = groupAttributes(record, true).flatMap((group) => group.rows.flatMap((row) => row.keys));

    expect([...keys].sort()).toEqual(Object.keys(record.attributes).sort());
  });

  it("groupAttributes_LeftOutKeys_AreNotShown", () => {
    const keys = groupAttributes(record, true, new Set(["tier"])).flatMap((group) =>
      group.rows.flatMap((row) => row.keys),
    );

    expect(keys).not.toContain("tier");
  });

  it("groupAttributes_DifferentValues_StayApart", () => {
    const groups = groupAttributes({ body: "", traceId: null, spanId: null, attributes: { a: "1", b: "2" } }, false);

    expect(groups).toEqual([
      {
        name: "Other",
        rows: [
          { keys: ["a"], label: "A", value: "1" },
          { keys: ["b"], label: "B", value: "2" },
        ],
      },
    ]);
  });
});
