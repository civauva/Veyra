import { render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../api/client";
import { api } from "../api/client";
import type { WebVitals } from "../api/types";
import { formatVital, isBrowserApp, useWebVitals, WebVitalsPanel } from "./WebVitalsPanel";

vi.mock("../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return { ...original, api: { webVitals: vi.fn() } };
});

const vitals: WebVitals = {
  app: [
    { name: "LCP", unit: "ms", p75: 1900, rating: "Good", count: 4812 },
    { name: "INP", unit: "ms", p75: 320, rating: "NeedsImprovement", count: 900 },
    { name: "CLS", unit: "1", p75: 0.31, rating: "Poor", count: 4700 },
    { name: "TTFB", unit: "ms", p75: 640, rating: "Good", count: 4812 },
  ],
  pages: [
    {
      page: "/vehicles/{id}",
      loads: 3100,
      vitals: [
        { name: "LCP", unit: "ms", p75: 2700, rating: "NeedsImprovement", count: 3100 },
        { name: "CLS", unit: "1", p75: 0.02, rating: "Good", count: 3000 },
      ],
    },
  ],
};

describe("WebVitalsPanel", () => {
  beforeEach(() => {
    vi.mocked(api.webVitals).mockResolvedValue(vitals);
  });

  it("shows the app's four vitals at the 75th percentile, rated, and no pages in Simple", () => {
    render(<WebVitalsPanel vitals={vitals} advanced={false} />);

    const panel = screen.getByRole("region", { name: /Web Vitals/ });
    expect(panel).toHaveTextContent("LCP p75");
    expect(panel).toHaveTextContent("1.9 s good");
    expect(panel).toHaveTextContent("320 ms needs improvement");
    expect(panel).toHaveTextContent("0.31 poor");
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    // Each vital is a figure, so Simple counts it among its four (VEY-242).
    expect(panel.querySelectorAll("[data-figure]")).toHaveLength(4);
  });

  it("reads the vitals of a service in its environment over the range", async () => {
    const { result } = renderHook(() => useWebVitals("shop-web", "production", "1h"));

    await waitFor(() => expect(result.current).toEqual(vitals));
    expect(api.webVitals).toHaveBeenCalledWith("shop-web", "production", "1h", expect.anything());
    expect(isBrowserApp(result.current)).toBe(true);
  });

  it("does not ask while it waits, and calls a service without vitals no browser app", () => {
    renderHook(() => useWebVitals("orders", null, "1h", true));

    expect(api.webVitals).not.toHaveBeenCalled();
    expect(isBrowserApp(null)).toBe(false);
    expect(isBrowserApp({ app: [], pages: [] })).toBe(false);
  });

  it("lists each page with its vitals in Advanced, leaving out what it did not send", () => {
    render(
      <MemoryRouter>
        <WebVitalsPanel vitals={vitals} advanced />
      </MemoryRouter>,
    );

    const row = screen.getByRole("row", { name: /\/vehicles\/\{id\}/ });
    const cells = within(row)
      .getAllByRole("cell")
      .map((cell) => cell.textContent);
    expect(cells).toEqual(["/vehicles/{id}", "3,100", "2.7 s", "—", "0.02", "—"]);
  });

  it("shows nothing for a service that sends no vitals", () => {
    const { container } = render(<WebVitalsPanel vitals={{ app: [], pages: [] }} advanced />);

    expect(container).toBeEmptyDOMElement();
  });

  it("formats times in ms or s and CLS as a score", () => {
    expect(formatVital({ name: "INP", unit: "ms", p75: 180, rating: "Good", count: 1 })).toBe("180 ms");
    expect(formatVital({ name: "CLS", unit: "1", p75: 0.04, rating: "Good", count: 1 })).toBe("0.04");
    expect(formatVital(undefined)).toBe("—");
  });
});
