import { describe, expect, it } from "vitest";

import { attributeLabel } from "./attributeNames";

describe("attributeLabel", () => {
  it("attributeLabel_KnownKey_SaysWhatItIs", () => {
    expect(attributeLabel("code.function.name")).toBe("Function");
    expect(attributeLabel("code.file.path")).toBe("Source file");
    expect(attributeLabel("code.line.number")).toBe("Line");
    expect(attributeLabel("otel.scope.name")).toBe("Reported by");
    expect(attributeLabel("otelcol.component.kind")).toBe("Agent part");
    expect(attributeLabel("http.response.status_code")).toBe("HTTP status");
    expect(attributeLabel("cur_mem_mib")).toBe("Memory in use (MiB)");
  });

  it("attributeLabel_UnknownSnakeCase_SpellsOutWordsAndUnit", () => {
    expect(attributeLabel("queue_wait_ms")).toBe("Queue wait (ms)");
    expect(attributeLabel("num_retries")).toBe("Number retries");
    expect(attributeLabel("req_size_bytes")).toBe("Request size (bytes)");
  });

  it("attributeLabel_UnknownDotted_KeepsTheLastStepAndItsSubjectWhenGeneric", () => {
    expect(attributeLabel("app.order.id")).toBe("Order ID");
    expect(attributeLabel("app.checkout.cart_total")).toBe("Cart total");
    expect(attributeLabel("shop.customer.tier")).toBe("Tier");
  });

  it("attributeLabel_CamelCase_SplitsTheWords", () => {
    expect(attributeLabel("orderId")).toBe("Order ID");
    expect(attributeLabel("RequestPath")).toBe("Request path");
  });

  it("attributeLabel_NothingToSpell_KeepsTheKey", () => {
    expect(attributeLabel("_")).toBe("_");
    expect(attributeLabel("")).toBe("");
  });
});
