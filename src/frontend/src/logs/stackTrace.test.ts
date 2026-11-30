import { describe, expect, it } from "vitest";

import { parseStackTrace, type StackFrame } from "./stackTrace";

/** The frames of a parsed trace, folded ones included, in order. */
function frames(text: string): StackFrame[] {
  return parseStackTrace(text).flatMap((part) =>
    part.kind === "frame" ? [part] : part.kind === "folded" ? part.frames : [],
  );
}

const dotnet = [
  "System.UnauthorizedAccessException: You do not have access to this setting type.",
  "   at Shop.API.Controllers.SettingsController.GetSetting(Int32 id) in D:\\Src\\API\\SettingsController.cs:line 161",
  "   at lambda_method1801(Closure, Object)",
  "   at Microsoft.AspNetCore.Mvc.Infrastructure.ActionMethodExecutor.Execute(ActionContext actionContext)",
  "--- End of stack trace from previous location ---",
  "   at Microsoft.AspNetCore.Routing.EndpointMiddleware.Invoke(HttpContext context)",
  "   at Shop.API.ErrorMiddleware.InvokeAsync(HttpContext context) in D:\\Src\\API\\ErrorMiddleware.cs:line 40",
].join("\n");

describe("parseStackTrace", () => {
  it("parseStackTrace_DotNet_ReadsMethodFileAndLine", () => {
    const first = frames(dotnet)[0];

    expect(first).toMatchObject({
      method: "Shop.API.Controllers.SettingsController.GetSetting(Int32 id)",
      file: "D:\\Src\\API\\SettingsController.cs",
      line: 161,
      own: true,
    });
  });

  it("parseStackTrace_DotNet_FoldsTheFrameworkFramesBetweenTheServicesOwn", () => {
    const parts = parseStackTrace(dotnet);

    expect(parts.map((part) => part.kind)).toEqual(["text", "frame", "folded", "frame"]);
    expect(parts[2]).toMatchObject({ kind: "folded" });
    expect(parts[2]?.kind === "folded" && parts[2].frames).toHaveLength(4);
    expect(parts[0]).toEqual({
      kind: "text",
      text: "System.UnauthorizedAccessException: You do not have access to this setting type.",
    });
  });

  it("parseStackTrace_Java_ReadsTheFileNameAndLine", () => {
    const parsed = frames(
      [
        "java.lang.IllegalStateException: closed",
        "\tat com.shop.orders.OrderService.place(OrderService.java:42)",
        "\tat org.springframework.web.servlet.DispatcherServlet.doDispatch(DispatcherServlet.java:1067)",
      ].join("\n"),
    );

    expect(parsed[0]).toMatchObject({
      method: "com.shop.orders.OrderService.place",
      file: "OrderService.java",
      line: 42,
    });
    expect(parsed[0]?.own).toBe(true);
    expect(parsed[1]?.own).toBe(false);
  });

  it("parseStackTrace_JavaScript_ReadsFileAndLineAndKnowsNodeModules", () => {
    const parsed = frames(
      [
        "TypeError: x is undefined",
        "    at placeOrder (/app/src/orders.js:12:7)",
        "    at Layer.handle (/app/node_modules/express/lib/router/layer.js:95:5)",
        "    at /app/src/index.js:3:1",
      ].join("\n"),
    );

    expect(parsed[0]).toMatchObject({ method: "placeOrder", file: "/app/src/orders.js", line: 12, own: true });
    expect(parsed[1]?.own).toBe(false);
    expect(parsed[2]).toMatchObject({ method: "", file: "/app/src/index.js", line: 3, own: true });
  });

  it("parseStackTrace_Python_ReadsFileLineAndFunction", () => {
    const parsed = frames(
      [
        "Traceback (most recent call last):",
        '  File "/app/orders/views.py", line 27, in place',
        "    order.save()",
        '  File "/usr/lib/python3.12/site-packages/django/db/models/base.py", line 814, in save',
      ].join("\n"),
    );

    expect(parsed[0]).toMatchObject({ method: "place", file: "/app/orders/views.py", line: 27, own: true });
    expect(parsed[1]?.own).toBe(false);
  });

  it("parseStackTrace_NoFrames_KeepsTheLinesAsText", () => {
    expect(parseStackTrace("Something broke\nand nothing says where")).toEqual([
      { kind: "text", text: "Something broke" },
      { kind: "text", text: "and nothing says where" },
    ]);
  });

  it("parseStackTrace_FrameWithFileAndLine_GivesItsPlaceAsTheTraceWritesIt", () => {
    expect(frames(dotnet)[0]?.place).toBe("SettingsController.cs:line 161");
    expect(frames("\tat com.shop.OrderService.place(OrderService.java:42)")[0]?.place).toBe("OrderService.java:42");
    expect(frames("    at placeOrder (/app/src/orders.js:12:7)")[0]?.place).toBe("orders.js:12");
    expect(frames('  File "/app/orders/views.py", line 27, in place')[0]?.place).toBe('views.py", line 27');
    expect(frames("   at lambda_method1801(Closure, Object)")[0]?.place).toBeNull();
  });
});
