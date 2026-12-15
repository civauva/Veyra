import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import type { AlertListItem } from "../api/types";
import { SilentBanner } from "./SilentBanner";

const silent = {
  id: "0195a000-0000-7000-8000-000000000249",
  rule: "not-reporting",
  environment: "production",
  block: { kind: "database", name: "microsoft.sql_server sql01", part: null },
  severity: "Critical",
  worst: "Critical",
  value: 5,
  peak: 5,
  peakAt: null,
  threshold: 5,
  windowSeconds: 300,
  openedAt: "2026-12-15T10:47:00Z",
  updatedAt: "2026-12-15T10:47:00Z",
  resolvedAt: null,
} as unknown as AlertListItem;

function show(alerts: AlertListItem[] | null) {
  return render(
    <MemoryRouter>
      <SilentBanner alerts={alerts} />
    </MemoryRouter>,
  );
}

describe("SilentBanner (VEY-249)", () => {
  it("says since when no figures arrived, and leads to the alert that says why", () => {
    show([silent]);

    const banner = screen.getByRole("status");
    expect(banner).toHaveTextContent(/No figures since \d{2}:\d{2}/);
    expect(banner).toHaveTextContent("the figures below are the last that arrived");
    expect(screen.getByRole("link", { name: "Why, and how to fix it" })).toHaveAttribute(
      "href",
      `/alerts/${silent.id}`,
    );
  });

  it("shows nothing while the server reports", () => {
    const { container } = show([{ ...silent, rule: "db-blocking" } as AlertListItem]);

    expect(container).toBeEmptyDOMElement();
  });

  it("shows nothing before the alerts arrive", () => {
    const { container } = show(null);

    expect(container).toBeEmptyDOMElement();
  });
});
