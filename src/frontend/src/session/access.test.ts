import { describe, expect, it } from "vitest";

import { adminAccess, sessionWith, supportAccess } from "../users/testAccess";
import { areaLevel, isAdmin, isSimpleOnly, mayReach, sensitiveShown } from "./access";

describe("areaLevel", () => {
  it("areaLevel_WithAccess_FollowsTheServer", () => {
    const session = sessionWith("Viewer", supportAccess);

    expect(areaLevel(session, "logs")).toBe("view");
    expect(areaLevel(session, "traces")).toBe("none");
    expect(mayReach(session, "alerts")).toBe(true);
    expect(mayReach(session, "alerts", "edit")).toBe(false);
  });

  it("areaLevel_AdminWithAccess_HasEveryAreaToEdit", () => {
    const session = sessionWith("Admin", { ...adminAccess, areas: {} });

    expect(areaLevel(session, "users")).toBe("edit");
    expect(isAdmin(session)).toBe(true);
  });

  it("areaLevel_WithoutAccess_FallsBackToTheRole", () => {
    // A server older than teams sends no access (ADR 0047): the role decides as before.
    expect(areaLevel({ role: "Viewer" }, "logs")).toBe("view");
    expect(areaLevel({ role: "Editor" }, "alerts")).toBe("edit");
    expect(areaLevel({ role: "Editor" }, "settings")).toBe("none");
    expect(areaLevel({ role: "Editor" }, "topology")).toBe("view");
    expect(areaLevel({ role: "Editor" }, "topology-maps")).toBe("view");
    expect(areaLevel({ role: "Viewer", mayReadAudit: true }, "audit-trail")).toBe("view");
    expect(areaLevel({ role: "Admin" }, "users")).toBe("edit");
    expect(isAdmin({ role: "Admin" })).toBe(true);
  });

  it("isSimpleOnly_FollowsTheAccessAndNeverHoldsWithoutIt", () => {
    expect(isSimpleOnly(sessionWith("Viewer", supportAccess))).toBe(true);
    expect(isSimpleOnly(sessionWith("Viewer"))).toBe(false);
    expect(isSimpleOnly(sessionWith("Admin", adminAccess))).toBe(false);
  });

  it("areaLevel_DuringAPreview_ReadsOnlyAndIsNoAdmin", () => {
    // View as is read-only (ADR 0047): the server refuses every change, so nothing offers one.
    const preview = { ...sessionWith("Admin", adminAccess), previewBy: { id: "priya", displayName: "Priya Raman" } };

    expect(areaLevel(preview, "alerts")).toBe("view");
    expect(mayReach(preview, "users")).toBe(true);
    expect(mayReach(preview, "alerts", "edit")).toBe(false);
    expect(isAdmin(preview)).toBe(false);
  });

  it("sensitiveShown_FollowsTheTeamsAndShowsEverythingWithoutAccessOrToAnAdmin", () => {
    // Support hides SQL text and request details but shows log bodies (testAccess.ts).
    expect(sensitiveShown(sessionWith("Viewer", supportAccess))).toEqual({
      sqlText: false,
      logBodies: true,
      requestDetails: false,
    });
    expect(sensitiveShown(sessionWith("Viewer"))).toEqual({ sqlText: true, logBodies: true, requestDetails: true });
    expect(sensitiveShown(sessionWith("Admin", { ...adminAccess, showSqlText: false }))).toEqual({
      sqlText: true,
      logBodies: true,
      requestDetails: true,
    });
  });
});
