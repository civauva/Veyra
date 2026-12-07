import { describe, expect, it } from "vitest";

import { setApart } from "./lineRepeats";

const record = {
  body: "Controlling board data failed",
  traceId: "3119e3f02a652e5776f3b0be48094ba2",
  spanId: "d4838027f6e9d352",
};

describe("setApart", () => {
  it("setApart_KeysThatRepeatTheTraceOrSpan_NamesThemForTheTraceAndLeavesThemOut", () => {
    const apart = setApart({
      ...record,
      attributes: { TraceId: record.traceId, SpanId: record.spanId, RequestPath: "/api/v1/jobs" },
    });

    expect(apart.traceKeys).toEqual(["TraceId"]);
    expect(apart.spanKeys).toEqual(["SpanId"]);
    expect(apart.attributes).toEqual({ RequestPath: "/api/v1/jobs" });
  });

  it("setApart_ParentSpan_IsTheTracesAndAnEmptyOneIsDropped", () => {
    expect(setApart({ ...record, attributes: { ParentId: "ef70be3d84a0bf25" } })).toMatchObject({
      parent: "ef70be3d84a0bf25",
      parentKeys: ["ParentId"],
      attributes: {},
    });
    expect(setApart({ ...record, attributes: { ParentId: "0000000000000000" } })).toMatchObject({
      parent: null,
      attributes: {},
    });
  });

  it("setApart_KeysThatRepeatTheMessage_AreNamedUnderItInsteadOfListed", () => {
    const apart = setApart({
      ...record,
      attributes: { "message_template.text": record.body, "@m": `${record.body} `, Category: "Jobs" },
    });

    expect(apart.messageKeys).toEqual(["message_template.text", "@m"]);
    expect(apart.attributes).toEqual({ Category: "Jobs" });
  });

  it("setApart_TraceIdOfAnotherTrace_StaysAnAttribute", () => {
    const apart = setApart({ ...record, attributes: { TraceId: "ffff0000ffff0000ffff0000ffff0000" } });

    expect(apart.traceKeys).toEqual([]);
    expect(apart.attributes).toEqual({ TraceId: "ffff0000ffff0000ffff0000ffff0000" });
  });
});
