import { render, screen, within } from "@testing-library/react";
import { MemoryRouter, Outlet, Route, Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  openDiskFilling,
  openMemoryLow,
  openCritical,
  openCriticalContext,
  openLogRule,
  resolvedLatency,
  resolvedWarning,
} from "../../../alerts/testAlerts";
import type * as client from "../../../api/client";
import { api } from "../../../api/client";
import type { Role } from "../../../api/types";
import type { ShellContext } from "../../../app/shellContext";
import { windowOf, type TimeChoice } from "../../../app/time";
import { SessionContext, type SessionValue } from "../../../session/SessionContext";
import { setDisplayZone } from "../../../time/zone";
import { expectNoDeadMarks } from "../../../ui/instruments";
import { ConsoleAlert } from "./ConsoleAlert";

vi.mock("../../../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return { ...original, api: { alert: vi.fn(), alertContext: vi.fn() } };
});

/**
 * The screen as a look's shell holds it, with a range in the top bar (ADR 0022).
 *
 * @param choice - The range the top bar names.
 * @param id - The alert in the address.
 * @returns The rendered screen.
 */
function renderInShell(choice: TimeChoice, id = openCritical.id) {
  const shell = {
    status: { snapshot: null, error: null, environment: null, settled: true, choose: () => undefined },
    setScene: () => undefined,
    bar: null,
    time: { choice, refreshMs: 30_000, live: false, window: () => windowOf(choice, Date.now()) },
    timeInBar: true,
  } satisfies ShellContext;

  return render(
    <SessionContext value={signedIn("Viewer")}>
      <MemoryRouter initialEntries={[`/alerts/${id}`]}>
        <Routes>
          <Route element={<Outlet context={shell} />}>
            <Route path="/alerts/:id" element={<ConsoleAlert />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </SessionContext>,
  );
}

/** A session signed in with a role. */
function signedIn(role: Role): SessionValue {
  return {
    state: {
      status: "signedIn",
      session: { id: "1", email: "a@example.com", displayName: "Ana", role, timeZone: "UTC", look: null },
    },
  } as unknown as SessionValue;
}

function renderAs(role: Role, id = openCritical.id) {
  return render(
    <SessionContext value={signedIn(role)}>
      <MemoryRouter initialEntries={[`/alerts/${id}`]}>
        <Routes>
          <Route path="/alerts/:id" element={<ConsoleAlert />} />
        </Routes>
      </MemoryRouter>
    </SessionContext>,
  );
}

beforeEach(() => {
  setDisplayZone("UTC");
  localStorage.setItem("veyra.view", "advanced");
  vi.mocked(api.alert).mockResolvedValue({ ...openCritical, incidentId: "inc-42", incidentKey: "INC-42" });
  vi.mocked(api.alertContext).mockResolvedValue(openCriticalContext);
});

describe("ConsoleAlert", () => {
  it("ConsoleAlert_Open_ShowsTheHeadFactsAndWaysOnward", async () => {
    renderAs("Admin");

    expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent("Critical · open");
    expect(screen.getByText(/^Rule:/)).toHaveTextContent("Rule: Error rate");
    expect(screen.getAllByRole("link", { name: "Error rate" })[0]).toHaveAttribute("href", "/alerts/rules/error-rate");
    expect(screen.getByRole("link", { name: "Open payments-gateway" })).toHaveAttribute(
      "href",
      "/services/payments-gateway",
    );
    // The thing the alert is about, named in the title, opens its page (ADR 0058).
    expect(screen.getByRole("link", { name: "payments-gateway" })).toHaveAttribute(
      "href",
      "/services/payments-gateway",
    );
    expect(screen.getByRole("link", { name: "Incident INC-42" })).toHaveAttribute("href", "/incidents/inc-42");
    expect(screen.getByRole("link", { name: "Rule settings" })).toHaveAttribute(
      "href",
      "/settings?section=Rules&rule=error-rate",
    );
  });

  it("ConsoleAlert_LowMemory_ShowsWhatVeyraSawWithTheFixInBothViews", async () => {
    for (const view of ["advanced", "simple"]) {
      localStorage.setItem("veyra.view", view);
      vi.mocked(api.alert).mockResolvedValue(openMemoryLow);

      const { unmount } = renderAs("Viewer", openMemoryLow.id);

      // The machine, the signal, SQL Server, and its setting: a passing moment, and the fix for the setting (VEY-106).
      const seen = await screen.findByRole("region", { name: "What Veyra saw" });
      expect(seen).toHaveTextContent("12 GB of 64 GB");
      expect(seen).toHaveTextContent("110 times");
      expect(seen).toHaveTextContent("Not set");
      expect(seen).toHaveTextContent(/came and went within moments/);
      expect(seen).toHaveTextContent("N'max server memory (MB)', 58368;");
      unmount();
    }
  });

  it("ConsoleAlert_InAShell_ReadsTheAlertOverTheChosenRange", async () => {
    const choice = { preset: null, from: "2026-11-10T06:00:00Z", to: "2026-11-10T08:00:00Z" };
    renderInShell(choice);

    await screen.findByRole("heading", { level: 1 });
    expect(api.alert).toHaveBeenCalledWith(
      openCritical.id,
      { from: "2026-11-10T06:00:00Z", to: "2026-11-10T08:00:00Z" },
      expect.anything(),
    );
    expect(screen.queryByText(/outside the chosen range/)).not.toBeInTheDocument();
  });

  it("ConsoleAlert_OutsideTheRange_SaysSoAndOffersTheAlertsTime", async () => {
    renderInShell({ preset: null, from: "2026-11-12T00:00:00Z", to: "2026-11-12T06:00:00Z" });

    const chart = await screen.findByRole("region", { name: /Error rate/ });
    expect(within(chart).getByText(/outside the chosen range/)).toBeVisible();
    expect(within(chart).getByRole("link", { name: "Show the alert's time" })).toHaveAttribute(
      "href",
      `/alerts/${openCritical.id}?${new URLSearchParams({
        from: "2026-11-10T06:28:00.000Z",
        to: "2026-11-10T07:44:00.000Z",
      }).toString()}`,
    );
  });

  it("ConsoleAlert_OutsideAShell_ReadsTheTimeAroundTheAlert", async () => {
    renderAs("Viewer");

    await screen.findByRole("heading", { level: 1 });
    expect(api.alert).toHaveBeenCalledWith(openCritical.id, null, expect.anything());
  });

  it("ConsoleAlert_Viewer_HasNoRuleSettings", async () => {
    renderAs("Viewer");

    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByRole("link", { name: "Rule settings" })).not.toBeInTheDocument();
  });

  it("ConsoleAlert_Context_ShowsTheLogsAroundItAndTheAffectedBlocks", async () => {
    renderAs("Viewer");

    const logs = await screen.findByRole("region", { name: "Logs around this" });
    expect(await within(logs).findByText("Payment declined by PSP: upstream timeout after 1800 ms")).toBeVisible();
    expect(within(logs).getByText("2 of 31")).toBeVisible();
    expect(within(logs).getByRole("link", { name: "Open in Explore →" })).toHaveAttribute(
      "href",
      `/explore/logs?${new URLSearchParams({
        q: "service:payments-gateway AND level>=warning",
        from: openCriticalContext.from,
        to: openCriticalContext.to,
      }).toString()}`,
    );

    const affected = screen.getByRole("region", { name: "Affected" });
    expect(within(affected).getByRole("row", { name: /payments-gateway/ })).toHaveTextContent("Critical");
    expect(within(affected).getByRole("row", { name: /orders-db/ })).toHaveTextContent("Warning");
    expect(within(affected).getByRole("row", { name: /web-02/ })).toHaveTextContent("Healthy");
    expect(
      within(affected)
        .getByRole("link", { name: /orders-db/ })
        .getAttribute("href"),
    ).toMatch(/^\/databases\//);
    expect(
      within(logs)
        .getAllByRole("link", { name: /Payment declined/ })[0]
        ?.getAttribute("href"),
    ).toMatch(/^\/explore\/logs\?q=/);
    expectNoDeadMarks(logs);
    expectNoDeadMarks(affected);
    expect(api.alertContext).toHaveBeenCalledWith(openCritical.id, expect.anything());
  });

  it("ConsoleAlert_Open_ExplainsWhatItMeansHowToFixAndTheRule", async () => {
    renderAs("Viewer");

    expect(await screen.findByRole("region", { name: "What it means" })).toBeVisible();
    expect(screen.getByRole("region", { name: "How to fix" })).toBeVisible();

    const rule = screen.getByRole("region", { name: "Rule" });
    expect(within(rule).getByText("Warning when")).toBeVisible();
    expect(within(rule).getByText("#ops-alerts, On-call, Incident bot")).toBeVisible();
  });

  it("ConsoleAlert_DiskAlert_ShowsTheDiskFiguresAndItsChart", async () => {
    vi.mocked(api.alert).mockResolvedValue(openDiskFilling);
    renderAs("Viewer", openDiskFilling.id);

    const figures = await screen.findByRole("region", { name: "Figures" });
    expect(within(figures).getByText("Full in")).toBeVisible();
    expect(screen.getByRole("region", { name: /Used space and forecast/ })).toBeVisible();
  });

  it("ConsoleAlert_SkippedMessage_SaysWhyWithoutLookingLikeAFailure", async () => {
    localStorage.setItem("veyra.view", "advanced");
    vi.mocked(api.alert).mockResolvedValue(resolvedWarning);
    renderAs("Viewer", resolvedWarning.id);

    const timeline = await screen.findByRole("region", { name: "Timeline" });
    const row = within(timeline)
      .getByText(/to On-call/)
      .closest("li");
    expect(row).toHaveTextContent("03:25Email to On-callNot sent: resolved within the wait.not sent");
    expect(row?.querySelector(".cn-pill")).toHaveClass("off");
    expect(row?.querySelector(".cn-pill")).not.toHaveClass("bad");
  });

  it("ConsoleAlert_SimpleView_KeepsToWhatItIsAndHowToFixIt", async () => {
    localStorage.setItem("veyra.view", "simple");
    vi.mocked(api.alert).mockResolvedValue(resolvedLatency);
    renderAs("Viewer", resolvedLatency.id);

    expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent("Resolved");
    // Simple keeps the headline, two figures, the chart, and how to fix it (VEY-88); the rest is for Advanced.
    expect(screen.queryByRole("region", { name: "Timeline" })).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Logs around this" })).not.toBeInTheDocument();
    expect(screen.getByRole("main")).toHaveAttribute("data-view", "simple");
    expect(screen.getByRole("region", { name: "Rule" }).closest(".advanced-only")).not.toBeNull();
  });

  it("ConsoleAlert_AgentLoss_ShowsWhatTheAgentWroteAndHowToFixIt", async () => {
    vi.mocked(api.alert).mockResolvedValue({
      ...openCritical,
      rule: "agent-loss",
      block: { kind: "host", name: "web-01", part: null, id: "host:production/web-01" },
      service: null,
      value: 3,
      peak: 3,
      threshold: 1,
      windowSeconds: 600,
      series: null,
      topErrors: [
        {
          message: "Exporting failed. Dropping data.",
          count: 3,
          first: openCritical.openedAt,
          last: openCritical.updatedAt,
        },
      ],
    });
    renderAs("Admin");

    expect(await screen.findByText(/^Rule:/)).toHaveTextContent("Rule: Agent losing telemetry");
    const wrote = screen.getByRole("region", { name: "What the agent wrote" });
    const line = within(wrote).getByRole("link", { name: /Exporting failed\. Dropping data\./ });
    expect(new URLSearchParams(line.getAttribute("href")?.split("?")[1]).get("q")).toBe(
      'service:otelcol-contrib level>=warning "Exporting failed. Dropping data."',
    );
    expectNoDeadMarks(wrote);
    expect(screen.queryByRole("region", { name: "Most frequent errors" })).not.toBeInTheDocument();
    expect(screen.getByText(/may have gaps/)).toBeVisible();
  });

  it("ConsoleAlert_LogRule_ChartsItsLinesAndSaysItsOwnWords", async () => {
    vi.mocked(api.alert).mockResolvedValue(openLogRule);
    renderAs("Editor", openLogRule.id);

    // The lines in the rule's window against its count, each moment opening its lines with the rule's query.
    const chart = await screen.findByRole("region", { name: /Lines in 5 minutes/ });
    expect(chart).toHaveTextContent("Billing charges failing");
    expect(
      within(chart)
        .getAllByRole("link")
        .map((link) => link.getAttribute("href"))
        .some((href) => href?.startsWith("/explore/logs?q=service%3Abilling")),
    ).toBe(true);
    expectNoDeadMarks(chart);

    // What it means and how to fix it, as the rule's author wrote them.
    expect(screen.getByText("Customers cannot pay: charges are being declined or failing.")).toBeVisible();
    expect(screen.getByText("Open the lines and check the card provider's status page.")).toBeVisible();

    // The rule is changed on its own page, by Editors, not on Settings.
    const rule = screen.getByRole("region", { name: "Rule" });
    expect(rule).toHaveTextContent('lines matching service:billing AND level>=error AND "Charge for"');
    expect(rule).toHaveTextContent("Editors change it on its page");
    expect(rule).toHaveTextContent("Warning whenmore than 5 lines");
    expect(screen.getByRole("link", { name: "The rule" })).toHaveAttribute(
      "href",
      "/alerts/log-rules/0b6a2c1e-8f1d-4c3a-9a77-2d5d7f8e9a10",
    );
    expect(screen.queryByRole("link", { name: "Rule settings" })).toBeNull();
  });
});
