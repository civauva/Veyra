import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../api/client";
import { api } from "../api/client";
import type { LogSummary } from "../api/types";
import { setDisplayZone } from "../time/zone";
import { ServiceLogs, summaryParams } from "./ServiceLogs";

vi.mock("../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return { ...original, api: { summarizeLogs: vi.fn() } };
});

/** A day of vpower2-api's logs: 4,000 records, 800 of them errors. */
const summary: LogSummary = {
  bucketSeconds: 3600,
  buckets: [
    { start: "2026-11-29T20:00:00Z", total: 1500, errors: 100 },
    { start: "2026-11-29T21:00:00Z", total: 2500, errors: 700 },
  ],
  services: [],
  total: 4000,
  errors: 800,
  levels: { Information: 3000, Warning: 200, Error: 800 },
};

function renderLogs(view: "simple" | "advanced", figures = true) {
  localStorage.setItem("veyra.view", view);

  return render(
    <MemoryRouter>
      <ServiceLogs service="vpower2-api" environment="Development" range="24h" figures={figures} />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  setDisplayZone("UTC");
  vi.mocked(api.summarizeLogs).mockResolvedValue(summary);
});

describe("ServiceLogs", () => {
  it("ServiceLogs_LogsOnly_ShowsItsRecordsErrorsShareAndChart", async () => {
    renderLogs("simple");

    expect(await screen.findByText(/sends logs, but no HTTP or runtime metrics/)).toBeVisible();
    expect(screen.getByText("4,000")).toBeVisible();
    expect(screen.getByText("800")).toBeVisible();
    expect(screen.getByText("20%")).toBeVisible();

    const chart = screen.getByRole("region", { name: "Records and errors" });
    const errors = within(chart).getByRole("link", { name: "Its errors" }).getAttribute("href") ?? "";
    // Explore's logs of the service at Error or worse, as terms of its query (ADR 0058).
    expect(errors.split("?")[0]).toBe("/explore/logs");
    expect(new URLSearchParams(errors.split("?")[1]).get("q")).toBe("service:vpower2-api AND level>=error");
    // Simple keeps to the figures and one chart; the levels are Advanced.
    expect(screen.queryByRole("region", { name: "Records per level" })).not.toBeInTheDocument();
  });

  it("ServiceLogs_Advanced_CountsItsRecordsPerLevelWorstFirst", async () => {
    renderLogs("advanced");

    const levels = await screen.findByRole("region", { name: "Records per level" });
    const rows = within(levels).getAllByRole("row").slice(1);
    expect(rows.map((row) => row.textContent)).toEqual(["Error800", "Warning200", "Info3,000"]);
  });

  it("ServiceLogs_WithoutFigures_KeepsItsFiguresToAdvanced", async () => {
    renderLogs("simple", false);

    // A browser app's Web Vitals are its figures in Simple (VEY-242); its log figures stay in Advanced.
    const figures = await screen.findByRole("region", { name: "Key figures" });
    expect(figures).toHaveClass("advanced-only");
    expect(screen.getByRole("region", { name: "Records and errors" })).not.toHaveClass("advanced-only");
  });

  it("ServiceLogs_NoLogsEither_SaysItSentNothing", async () => {
    vi.mocked(api.summarizeLogs).mockResolvedValue({ ...summary, buckets: [], total: 0, errors: 0, levels: {} });
    renderLogs("simple");

    expect(
      await screen.findByText(/sent no logs and no HTTP or runtime metrics within the last 24 hours/),
    ).toBeVisible();
  });

  it("summaryParams_Preset_CountsTheWindowBackFromNowForTheService", () => {
    const params = summaryParams("vpower2-api", "Development", "1h", Date.parse("2026-11-29T22:00:00Z"));

    expect(params.get("from")).toBe("2026-11-29T21:00:00.000Z");
    expect(params.get("to")).toBe("2026-11-29T22:00:00.000Z");
    expect(params.getAll("service")).toEqual(["vpower2-api"]);
    expect(params.getAll("environment")).toEqual(["Development"]);
  });
});
