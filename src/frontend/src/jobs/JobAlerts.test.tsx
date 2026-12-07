import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../api/client";
import { api } from "../api/client";
import type { AlertListItem } from "../api/types";
import { JobAlerts } from "./JobAlerts";
import { customerSync } from "./testJobs";

vi.mock("../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return { ...original, api: { alerts: vi.fn() } };
});

/** The warning the failed-job rule raised on CustomerSync (ADR 0059). */
const failedAlert: AlertListItem = {
  id: "0193a2b4-0000-7000-8000-000000000301",
  rule: "job-failed",
  pageArea: "now",
  environment: "production",
  block: { kind: "service", name: "CustomerSync", part: "CustomerSync", id: "service:production/CustomerSync" },
  severity: "Warning",
  worst: "Warning",
  value: 1,
  peak: 1,
  peakAt: null,
  threshold: 1,
  windowSeconds: 86_400,
  openedAt: "2026-11-26T14:47:00Z",
  updatedAt: "2026-11-26T14:59:00Z",
  resolvedAt: null,
  area: null,
};

/** Renders the job's alerts, as its Now does. */
function renderAlerts() {
  return render(
    <MemoryRouter>
      <JobAlerts job={customerSync} />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  localStorage.clear();
  vi.mocked(api.alerts).mockResolvedValue({ items: [failedAlert], next: null });
});

describe("JobAlerts", () => {
  it("JobAlerts_OpenAlert_SaysWhatFailedAndLeadsToTheAlert", async () => {
    renderAlerts();

    const status = await screen.findByRole("status");
    expect(status).toHaveTextContent("CustomerSync: job CustomerSync failed.");
    expect(screen.getByRole("link", { name: "Alert details" })).toHaveAttribute("href", `/alerts/${failedAlert.id}`);
  });

  it("JobAlerts_AnyJob_AsksTheServerForTheOpenAlertsOfTheJobRules", async () => {
    renderAlerts();

    await waitFor(() =>
      expect(api.alerts).toHaveBeenCalledWith(
        expect.objectContaining({
          state: "open",
          kind: "service",
          block: "CustomerSync",
          part: "CustomerSync",
          environment: "production",
          rules: ["job-failed", "db-agent-job", "db-job-overrun", "db-job-late"],
        }),
        null,
        expect.anything(),
      ),
    );
  });

  it("JobAlerts_NoOpenAlert_SaysNothing", async () => {
    vi.mocked(api.alerts).mockResolvedValue({ items: [], next: null });
    const { container } = renderAlerts();

    await waitFor(() => expect(api.alerts).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });
});
