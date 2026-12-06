import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../../../api/client";
import { api } from "../../../api/client";
import type { Role, Session } from "../../../api/types";
import { checkoutContext, checkoutDetails, checkoutSummary } from "../../../incidents/testIncidents";
import { SignedIn } from "../../../test/signedIn";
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
});
