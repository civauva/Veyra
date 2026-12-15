import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation, useNavigationType } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../../../api/client";
import { api, ApiError } from "../../../api/client";
import type { Role, Session } from "../../../api/types";
import { checkoutContext, checkoutDetails, checkoutSummary, incidentMessage } from "../../../incidents/testIncidents";
import { SignedIn } from "../../../test/signedIn";
import { inSimple } from "../../../test/simpleView";
import { setDisplayZone } from "../../../time/zone";
import { usePageParams } from "../../../ui/embedded";
import { ConsoleIncident } from "./ConsoleIncident";

vi.mock("../../../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return {
    ...original,
    api: {
      incident: vi.fn(),
      incidentContext: vi.fn(),
      incidentSummary: vi.fn(),
      acknowledgeIncident: vi.fn(),
      unacknowledgeIncident: vi.fn(),
      ignoreIncident: vi.fn(),
    },
  };
});

/** A thing's own page, standing in for Console's: it says which address it was given. */
function PageOf(kind: string) {
  return function OwnPage() {
    const params = usePageParams();

    return (
      <p>
        {kind} page of {Object.values(params).filter(Boolean).join(" ")}
      </p>
    );
  };
}

vi.mock("..", () => ({
  consoleLook: {
    screens: {
      service: PageOf("service"),
      host: PageOf("host"),
      database: PageOf("database"),
      container: PageOf("container"),
      "uptime-check": PageOf("check"),
    },
  },
}));

/** A person with a role, who sees every area at its level. */
function person(role: Role): Session {
  return {
    id: "1",
    email: "a@example.com",
    displayName: "Ana",
    role,
    timeZone: "UTC",
    look: { chosen: "console", default: "console", mayChoose: true },
  };
}

/** The address's query and how the page got there, so a test sees `act` leave it without a new history entry. */
function Where() {
  const location = useLocation();
  const how = useNavigationType();

  return <output aria-label="Address">{`${location.search || "(none)"} ${how}`}</output>;
}

/**
 * The incident page at an address.
 *
 * @param path - The address.
 * @param role - Who looks at it.
 */
function renderAt(path: string, role: Role = "Viewer") {
  return render(
    <SignedIn session={person(role)}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/incidents/:id/:part?/:name?" element={<ConsoleIncident />} />
          <Route path="/databases/:engine/:server/:area?" element={<p>The database server&apos;s own page</p>} />
        </Routes>
        <Where />
      </MemoryRouter>
    </SignedIn>,
  );
}

beforeEach(() => {
  setDisplayZone("UTC");
  localStorage.setItem("veyra.view", "simple");
  vi.mocked(api.incident).mockResolvedValue(checkoutDetails);
  vi.mocked(api.incidentContext).mockResolvedValue(checkoutContext);
  vi.mocked(api.incidentSummary).mockResolvedValue(checkoutSummary);
});

describe("ConsoleIncident", () => {
  it("draws the row, the strip with the likely cause first, and Now", async () => {
    renderAt("/incidents/inc-51");

    expect(await screen.findByRole("heading", { level: 1, name: checkoutDetails.incident.title })).toBeVisible();
    expect(screen.getByText("orders-api: latency 2.8 s, threshold 1 s", { selector: ".inc-effect" })).toBeVisible();
    expect(screen.getByText("Nobody has acknowledged it")).toBeVisible();

    const strip = screen.getByRole("navigation", { name: "In the incident" });
    const links = within(strip)
      .getAllByRole("link")
      .map((link) => link.textContent);

    expect(links).toEqual(["Now", "sql-01cause", "orders-api", "billing-api", "Timeline"]);
    expect(within(strip).getByRole("link", { name: "Now" })).toHaveAttribute("aria-current", "page");

    const now = await screen.findByRole("region", { name: "sql-01 is the likely cause" });

    expect(within(now).getByText(/orders-api and billing-api depend on it, so they suffer too\./)).toBeVisible();
    expect(within(now).getByRole("link", { name: "sql-01" })).toHaveAttribute(
      "href",
      "/incidents/inc-51/database/microsoft.sql_server%20sql-01",
    );
  });

  it("opens the cause under the strip with the area its alert is about, drawn by its own page", async () => {
    const user = userEvent.setup();

    renderAt("/incidents/inc-51/database/microsoft.sql_server%20sql-01");

    expect(await screen.findByText("database page of microsoft.sql_server sql-01 blocking")).toBeVisible();
    expect(screen.getByText("sql-01's Blocking area, as on its own page · the likely cause")).toBeVisible();

    const strip = screen.getByRole("navigation", { name: "In the incident" });

    expect(within(strip).getByRole("link", { name: /sql-01/ })).toHaveAttribute("aria-current", "page");

    await user.click(screen.getByRole("link", { name: "sql-01's page ›" }));

    expect(await screen.findByText("The database server's own page")).toBeVisible();
  });

  it("gives a service's page its environment", async () => {
    renderAt("/incidents/inc-51/service/orders-api");

    expect(await screen.findByText("service page of orders-api routes production")).toBeVisible();
    expect(screen.getByRole("link", { name: "orders-api's page ›" })).toHaveAttribute(
      "href",
      "/services/orders-api/routes?environment=production",
    );
  });

  it("says a container whose host is not known has no page of its own", async () => {
    const [cause, ...rest] = checkoutSummary.things;
    const container = { ...(cause as (typeof rest)[number]), id: null, kind: "container", name: "shop-api" };

    vi.mocked(api.incidentSummary).mockResolvedValue({
      ...checkoutSummary,
      things: [{ ...container, label: "shop-api", opens: false }, ...rest],
    });

    renderAt("/incidents/inc-51/container/shop-api");

    expect(await screen.findByText(/shop-api has no page of its own/)).toBeVisible();
  });

  it("gives a resolved incident's links its own time when the address names none", async () => {
    vi.mocked(api.incidentSummary).mockResolvedValue({
      ...checkoutSummary,
      state: "resolved",
      openedAt: "2026-11-07T07:12:00.000Z",
      resolvedAt: "2026-11-07T07:40:00.000Z",
    });

    renderAt("/incidents/inc-51");

    const strip = await screen.findByRole("navigation", { name: "In the incident" });

    expect(await within(strip).findByRole("link", { name: "orders-api" })).toHaveAttribute(
      "href",
      "/incidents/inc-51/service/orders-api?from=2026-11-07T06%3A42%3A00.000Z&to=2026-11-07T07%3A50%3A00.000Z",
    );
  });

  it("says a thing the person may not see stays closed", async () => {
    vi.mocked(api.incidentSummary).mockResolvedValue({
      ...checkoutSummary,
      things: checkoutSummary.things.map((thing) => ({ ...thing, opens: !thing.cause })),
    });

    renderAt("/incidents/inc-51/database/microsoft.sql_server%20sql-01");

    expect(await screen.findByText(/Your teams do not let you see sql-01/)).toBeVisible();
    expect(screen.queryByRole("link", { name: "sql-01's page ›" })).toBeNull();
  });

  it("shows in Simple how to fix the likely cause, and leaves Timeline and the investigation to Advanced", async () => {
    const { container } = renderAt("/incidents/inc-51");

    const fix = await screen.findByRole("region", { name: "How to fix it" });

    expect(fix.closest(".advanced-only")).toBeNull();
    expect(within(fix).getByText(/Sessions on .*sql-01.* wait for locks/)).toBeVisible();
    expect(within(fix).getAllByRole("listitem").length).toBeGreaterThan(0);
    expect(within(fix).getByRole("link", { name: /Everything about this alert/ })).toHaveAttribute(
      "href",
      "/alerts/alert-sql-01#fix",
    );

    const strip = screen.getByRole("navigation", { name: "In the incident" });

    expect(within(strip).getByRole("link", { name: "Timeline" }).closest("li")).toHaveClass("advanced-only");
    expect(screen.getByRole("region", { name: "Investigation context" }).closest(".advanced-only")).not.toBeNull();

    const shown = inSimple(container);

    expect(shown.figures.length).toBeLessThanOrEqual(4);
    expect(shown.charts.length).toBeLessThanOrEqual(1);
  });

  it("tells the short story on Timeline", async () => {
    renderAt("/incidents/inc-51/timeline");

    const story = await screen.findByRole("region", { name: "What happened" });
    const moments = within(story)
      .getAllByRole("listitem")
      .map((item) => item.textContent);

    expect(moments[0]).toContain("orders-api");
    expect(moments.some((moment) => moment?.includes("sql-01") && moment.includes("the likely cause"))).toBe(true);
  });

  it("lets Editors acknowledge it, and offers the runbook of its likely cause", async () => {
    const user = userEvent.setup();

    vi.mocked(api.acknowledgeIncident).mockResolvedValue({
      ...checkoutDetails.incident,
      state: "acknowledged",
      acknowledgedBy: "Ana",
    });

    renderAt("/incidents/inc-51", "Editor");

    expect(await screen.findByRole("link", { name: "Runbook: blocking ›" })).toHaveAttribute(
      "href",
      "https://wiki.example.com/runbooks/blocking",
    );

    await user.click(screen.getByRole("button", { name: "Acknowledge" }));

    expect(api.acknowledgeIncident).toHaveBeenCalledWith("inc-51");
  });

  it("leaves Acknowledge out for Viewers", async () => {
    renderAt("/incidents/inc-51");

    await screen.findByRole("heading", { level: 1 });

    expect(screen.queryByRole("button", { name: "Acknowledge" })).toBeNull();
  });

  describe("a message's link (ADR 0064)", () => {
    it("asks an Editor to acknowledge it, does it, and takes act out of the address without a new entry", async () => {
      const user = userEvent.setup();
      vi.mocked(api.acknowledgeIncident).mockResolvedValue({
        ...checkoutDetails.incident,
        state: "acknowledged",
        acknowledgedBy: "Ana",
      });

      renderAt("/incidents/inc-51?act=acknowledge&range=24h", "Editor");

      const card = await screen.findByRole("region", { name: "Acknowledge INC-51?" });
      expect(card).toHaveFocus();
      expect(within(card).getByText(/reminders stop/)).toBeVisible();
      // The question sits above the incident's row.
      expect(card.compareDocumentPosition(screen.getByRole("heading", { level: 1 }))).toBe(
        Node.DOCUMENT_POSITION_FOLLOWING,
      );

      await user.click(within(card).getByRole("button", { name: "Acknowledge" }));

      expect(api.acknowledgeIncident).toHaveBeenCalledWith("inc-51");
      expect(await screen.findByText(/^You acknowledged INC-51./)).toHaveAttribute("role", "status");
      expect(screen.queryByRole("region", { name: "Acknowledge INC-51?" })).toBeNull();
      expect(screen.getByRole("status", { name: "Address" })).toHaveTextContent("?range=24h REPLACE");
    });

    it("asks an Editor to ignore its alerts for an hour, through the ignore call", async () => {
      const user = userEvent.setup();
      vi.mocked(api.ignoreIncident).mockResolvedValue(checkoutDetails.incident);

      renderAt("/incidents/inc-51?act=ignore", "Editor");

      const card = await screen.findByRole("region", { name: "Ignore INC-51's alerts for 1 hour?" });
      await user.click(within(card).getByRole("button", { name: "Ignore for 1 hour" }));

      expect(api.ignoreIncident).toHaveBeenCalledWith("inc-51", 1);
      expect(await screen.findByText(/^INC-51's alerts are ignored for 1 hour./)).toHaveAttribute("role", "status");
    });

    it("closes the question on Not now without doing anything", async () => {
      const user = userEvent.setup();

      renderAt("/incidents/inc-51?act=ignore", "Editor");

      const card = await screen.findByRole("region", { name: "Ignore INC-51's alerts for 1 hour?" });
      await user.click(within(card).getByRole("button", { name: "Not now" }));

      expect(api.ignoreIncident).not.toHaveBeenCalled();
      expect(screen.queryByRole("region", { name: /Ignore INC-51/ })).toBeNull();
      expect(screen.getByRole("status", { name: "Address" })).toHaveTextContent("(none) REPLACE");
    });

    it("keeps the question with the reason when the server refuses", async () => {
      const user = userEvent.setup();
      vi.mocked(api.ignoreIncident).mockRejectedValue(new ApiError(409, "The incident is resolved."));

      renderAt("/incidents/inc-51?act=ignore", "Editor");

      const card = await screen.findByRole("region", { name: "Ignore INC-51's alerts for 1 hour?" });
      await user.click(within(card).getByRole("button", { name: "Ignore for 1 hour" }));

      expect(await within(card).findByRole("alert")).toHaveTextContent("The incident is resolved.");
      expect(screen.getByRole("status", { name: "Address" })).toHaveTextContent("?act=ignore");
    });

    it("tells a Viewer why they cannot, with nothing to press but Close", async () => {
      const user = userEvent.setup();

      renderAt("/incidents/inc-51?act=acknowledge");

      const card = await screen.findByRole("region", { name: "You cannot acknowledge INC-51" });
      expect(within(card).getByText(/take an Editor or Admin/)).toBeVisible();
      expect(within(card).queryByRole("button", { name: "Acknowledge" })).toBeNull();

      await user.click(within(card).getByRole("button", { name: "Close" }));

      expect(screen.queryByRole("region", { name: "You cannot acknowledge INC-51" })).toBeNull();
      expect(api.acknowledgeIncident).not.toHaveBeenCalled();
    });

    it("says a resolved incident is already resolved", async () => {
      vi.mocked(api.incident).mockResolvedValue({
        ...checkoutDetails,
        incident: { ...checkoutDetails.incident, state: "resolved", resolvedAt: "2026-11-07T07:40:00.000Z" },
      });

      renderAt("/incidents/inc-51?act=ignore", "Editor");

      const card = await screen.findByRole("region", { name: "INC-51 is already resolved" });
      expect(within(card).getByText(/nothing to ignore/)).toBeVisible();
      expect(within(card).queryByRole("button", { name: "Ignore for 1 hour" })).toBeNull();
    });
  });

  it("says when a quiet incident resolves, with what quiet means", async () => {
    const user = userEvent.setup();
    vi.mocked(api.incident).mockResolvedValue({
      ...checkoutDetails,
      incident: {
        ...checkoutDetails.incident,
        quietSince: "2026-11-07T10:42:00.000Z",
        resolvesAt: "2026-11-07T10:47:00.000Z",
      },
    });

    renderAt("/incidents/inc-51");

    expect(await screen.findByText("Quiet since 10:42 · resolves at 10:47")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "What Quiet means" }));
    expect(screen.getByRole("tooltip")).toHaveTextContent(/resolves at the time shown unless a related alert opens/);
  });

  it("lists the incident's messages on the Advanced timeline, a skipped one with its reason", async () => {
    localStorage.setItem("veyra.view", "advanced");
    vi.mocked(api.incident).mockResolvedValue({
      ...checkoutDetails,
      messages: [
        incidentMessage({ lastAttemptAt: "2026-11-07T07:14:00.000Z", sentAt: "2026-11-07T07:14:00.000Z" }),
        incidentMessage({
          channelName: "Ops lead",
          state: "Skipped",
          attempts: 0,
          nextAttemptAt: "2026-11-07T07:17:00.000Z",
          skipReason: "resolved within the wait",
          notice: "Resolved",
        }),
      ],
    });

    renderAt("/incidents/inc-51/timeline");

    const timeline = await screen.findByRole("region", { name: "Incident timeline" });
    const rows = within(timeline)
      .getAllByRole("listitem")
      .map((row) => row.textContent);

    expect(rows).toContain("07:14Opened messageEmail to On-callsent");
    expect(rows).toContain("07:17Resolved messageEmail to Ops lead · Not sent: resolved within the wait.not sent");
    const skipped = within(timeline)
      .getByText(/Ops lead/)
      .closest("li");
    expect(skipped?.querySelector(".cn-pill")).toHaveClass("off");
  });
});
