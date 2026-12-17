import { describe, expect, it } from "vitest";

import type { FrontEnd } from "../api/types";
import { allowFix, frontEndState, isLocalOrigin, serviceFrom, whereWords } from "./frontEndWords";

const never = { takenAt: null, takenOrigin: null, refusedAt: null, refusedOrigin: null };

const shop: FrontEnd = {
  id: "f1",
  name: "Shop web app",
  service: "shop-web",
  environment: "production",
  origins: ["https://shop.example.com"],
  allowLocalDevelopment: false,
  lastHour: { taken: 0, refusedByOrigin: 0, refusedByLimit: 0 },
  seen: never,
};

describe("serviceFrom", () => {
  it("makes a service name of what people call the front end", () => {
    expect(serviceFrom("VP@Malac")).toBe("vp-malac");
    expect(serviceFrom("  Shop web app ")).toBe("shop-web-app");
    expect(serviceFrom("Ärzte-Portal 2")).toBe("rzte-portal-2");
    expect(serviceFrom("@@")).toBe("");
  });
});

describe("frontEndState", () => {
  it("waits until a page arrives, and says when one was refused after the last taken", () => {
    expect(frontEndState(shop)).toBe("waiting");
    expect(frontEndState({ ...shop, seen: { ...never, takenAt: "2026-12-17T09:00:00Z" } })).toBe("receiving");
    expect(
      frontEndState({
        ...shop,
        seen: { ...never, takenAt: "2026-12-17T09:00:00Z", refusedAt: "2026-12-17T09:01:00Z" },
      }),
    ).toBe("refused");
    expect(
      frontEndState({
        ...shop,
        seen: { ...never, takenAt: "2026-12-17T09:02:00Z", refusedAt: "2026-12-17T09:01:00Z" },
      }),
    ).toBe("receiving");
  });
});

describe("whereWords", () => {
  it("names the websites and this machine", () => {
    expect(whereWords(shop)).toBe("shop.example.com");
    expect(whereWords({ ...shop, origins: [], allowLocalDevelopment: true })).toBe("On a developer's machine");
    expect(whereWords({ ...shop, allowLocalDevelopment: true })).toBe("shop.example.com and on a developer's machine");
  });
});

describe("isLocalOrigin and allowFix", () => {
  it("tells this machine from a site", () => {
    expect(isLocalOrigin("https://localhost:7080")).toBe(true);
    expect(isLocalOrigin("http://127.0.0.1:5173")).toBe(true);
    expect(isLocalOrigin("http://[::1]:5000")).toBe(true);
    expect(isLocalOrigin("https://app-test.malac.local")).toBe(false);
    expect(isLocalOrigin("not a site")).toBe(false);
  });

  it("allows a refused site by adding it, and this machine by switching it on", () => {
    expect(allowFix("https://app-test.malac.local")).toEqual({
      label: "Allow app-test.malac.local",
      local: false,
      origin: "https://app-test.malac.local",
    });
    expect(allowFix("https://localhost:7080")).toEqual({ label: "Allow this machine", local: true, origin: null });
    expect(allowFix(null)).toBeNull();
    expect(allowFix("not a site")).toBeNull();
  });
});
