import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../../../api/client";
import { api } from "../../../api/client";
import type { Session } from "../../../api/types";
import { checkoutContext, checkoutDetails, checkoutSummary } from "../../../incidents/testIncidents";
import { serverBackups, serverOverview } from "../../../metrics/database/testServerOverview";
import { SignedIn } from "../../../test/signedIn";
import { setDisplayZone } from "../../../time/zone";
import { ConsoleIncident } from "./ConsoleIncident";

/*
 * The things of an incident drawn by their real pages (ADR 0058), not stand-ins: a page inside the incident reads its
 * server, service, or host from what the incident gives it, never from the incident's own address.
 */

vi.mock("../../../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();
  const mocks: Record<string | symbol, ReturnType<typeof vi.fn>> = {};

  // Every read the pages make that a test does not answer stays pending, so the page shows it is reading.
  return {
    ...original,
    api: new Proxy(mocks, {
      get: (target, key) => (target[key] ??= vi.fn(() => new Promise(() => {}))),
    }),
  };
});

const person: Session = {
  id: "1",
  email: "a@example.com",
  displayName: "Ana",
  role: "Viewer",
  timeZone: "UTC",
  look: { chosen: "console", default: "console", mayChoose: true },
};

/** The incident at an address, with its things drawn by their real pages. */
function renderAt(path: string) {
  return render(
    <SignedIn session={person}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/incidents/:id/:part?/:name?" element={<ConsoleIncident />} />
        </Routes>
      </MemoryRouter>
    </SignedIn>,
  );
}

/** Every address the page links to. */
function hrefs(): string[] {
  return [...document.querySelectorAll("a[href]")].map((link) => link.getAttribute("href") ?? "");
}

beforeEach(() => {
  setDisplayZone("UTC");
  localStorage.setItem("veyra.view", "advanced");
  vi.mocked(api.incident).mockResolvedValue(checkoutDetails);
  vi.mocked(api.incidentContext).mockResolvedValue(checkoutContext);
  vi.mocked(api.incidentSummary).mockResolvedValue(checkoutSummary);
  vi.mocked(api.databaseOverview).mockResolvedValue(serverOverview);
  vi.mocked(api.databaseBackups).mockResolvedValue(serverBackups);
});

describe("ConsoleIncident with the things' real pages", () => {
  it("ConsoleIncident_RealDatabasePage_ReadsAndLinksItsOwnServer", { timeout: 20_000 }, async () => {
    renderAt("/incidents/inc-51/database/microsoft.sql_server%20sql-01");

    // The real page loads lazily, as in the app, so its first draw may take a while under a full run.
    expect(await screen.findByText("Active blocking sessions", undefined, { timeout: 15_000 })).toBeInTheDocument();
    expect(api.databaseOverview).toHaveBeenCalledWith(
      "microsoft.sql_server",
      "sql-01",
      expect.anything(),
      expect.anything(),
      expect.anything(),
    );

    // The Blocking area leads to the server's Live, not to a server without a name.
    await waitFor(() =>
      expect(hrefs().some((href) => href.startsWith("/databases/microsoft.sql_server/sql-01/live"))).toBe(true),
    );
    expect(hrefs().filter((href) => href.includes("/databases//"))).toEqual([]);
  });

  it("ConsoleIncident_RealServicePage_ReadsItsOwnService", { timeout: 20_000 }, async () => {
    renderAt("/incidents/inc-51/service/orders-api");

    await waitFor(() => expect(api.serviceMetrics).toHaveBeenCalled(), { timeout: 15_000 });
    expect(vi.mocked(api.serviceMetrics).mock.calls[0]?.slice(0, 2)).toEqual(["orders-api", "production"]);
    expect(hrefs().filter((href) => href.startsWith("/services//"))).toEqual([]);
  });
});
