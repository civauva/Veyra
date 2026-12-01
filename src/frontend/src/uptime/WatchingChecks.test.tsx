import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../api/client";
import { api } from "../api/client";
import type { AccessSummary, Session } from "../api/types";
import { SignedIn } from "../test/signedIn";
import { adminAccess, sessionWith } from "../users/testAccess";
import { shopCheck } from "./testUptime";
import { WatchingChecks } from "./WatchingChecks";

vi.mock("../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return { ...original, api: { uptimeChecks: vi.fn() } };
});

const readerAccess: AccessSummary = { ...adminAccess, isAdmin: false, areas: { uptime: "view" } };

const editorAccess: AccessSummary = { ...adminAccess, isAdmin: false, areas: { uptime: "edit" } };

const blindAccess: AccessSummary = { ...adminAccess, isAdmin: false, areas: { metrics: "view" } };

function renderPanel(session: Session = sessionWith("Editor", editorAccess)) {
  render(
    <SignedIn session={session}>
      <MemoryRouter initialEntries={["/metrics/services/shop-web?environment=production"]}>
        <WatchingChecks watches={{ kind: "service", name: "shop-web" }} environment="production" />
      </MemoryRouter>
    </SignedIn>,
  );
}

beforeEach(() => {
  vi.mocked(api.uptimeChecks).mockResolvedValue({ checks: [shopCheck], up: 0, down: 1, waiting: 0, paused: 0 });
});

describe("WatchingChecks", () => {
  it("WatchingChecks_Service_AsksTheServerForItsChecksAndOpensEach", async () => {
    renderPanel();

    const panel = await screen.findByRole("region", { name: "Uptime checks" });
    const link = await within(panel).findByRole("link", { name: /Shop/ });

    expect(api.uptimeChecks).toHaveBeenCalledWith(
      expect.objectContaining({ environment: "production", watches: { kind: "service", name: "shop-web" } }),
      expect.anything(),
    );
    expect(link).toHaveAttribute("href", expect.stringContaining(`/uptime/${shopCheck.id}`));
    expect(link).toHaveTextContent("Down");
    expect(link).toHaveTextContent("99.17%");
  });

  it("WatchingChecks_NoneForAnEditor_OffersToAddOneWatchingIt", async () => {
    vi.mocked(api.uptimeChecks).mockResolvedValue({ checks: [], up: 0, down: 0, waiting: 0, paused: 0 });
    renderPanel();

    const panel = await screen.findByRole("region", { name: "Uptime checks" });

    expect(await within(panel).findByText("No uptime check watches the service shop-web.")).toBeVisible();
    expect(within(panel).getByRole("link", { name: "Add a check" })).toHaveAttribute(
      "href",
      expect.stringContaining("/uptime?add=service%3Ashop-web"),
    );
  });

  it("WatchingChecks_NoneForAReader_OffersNothingToAdd", async () => {
    vi.mocked(api.uptimeChecks).mockResolvedValue({ checks: [], up: 0, down: 0, waiting: 0, paused: 0 });
    renderPanel(sessionWith("Viewer", readerAccess));

    const panel = await screen.findByRole("region", { name: "Uptime checks" });

    await within(panel).findByText("No uptime check watches the service shop-web.");
    expect(within(panel).queryByRole("link", { name: "Add a check" })).not.toBeInTheDocument();
  });

  it("WatchingChecks_TeamsWithoutUptime_ShowNothingAndAskNothing", () => {
    renderPanel(sessionWith("Viewer", blindAccess));

    expect(screen.queryByRole("region", { name: "Uptime checks" })).not.toBeInTheDocument();
    expect(api.uptimeChecks).not.toHaveBeenCalled();
  });
});
