import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../api/client";
import { api } from "../api/client";
import type { Session, TopologyNode } from "../api/types";
import { SignedIn } from "../test/signedIn";
import { forgetFollows } from "../things/useFollows";
import { shopNodes } from "./testTopology";
import { WatchBlock } from "./WatchBlock";

vi.mock("../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return { ...original, api: { follows: vi.fn(), follow: vi.fn(), unfollow: vi.fn() } };
});

/** A person with the given role. */
function person(role: Session["role"]): Session {
  return {
    id: "1",
    email: "dana@example.com",
    displayName: "Dana Kim",
    role,
    timeZone: "UTC",
    look: { chosen: "console", default: "forecast", mayChoose: true },
  };
}

/** The block's watch actions, for a person, in a range of the last hour. */
function renderWatch(node: TopologyNode, session: Session | null) {
  const inside = (
    <MemoryRouter initialEntries={["/topology?range=1h"]}>
      <WatchBlock node={node} />
    </MemoryRouter>
  );

  return render(session ? <SignedIn session={session}>{inside}</SignedIn> : inside);
}

beforeEach(() => {
  forgetFollows();
  vi.mocked(api.follows).mockResolvedValue([]);
});

describe("WatchBlock", () => {
  it("WatchBlock_EditorOnAService_OffersFollowAnUptimeCheckAndAnAlertOnItsLogs", async () => {
    renderWatch(shopNodes.orders, person("Editor"));

    expect(await screen.findByRole("button", { name: "Follow" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Add uptime check" })).toHaveAttribute(
      "href",
      "/checks?add=service%3Aorders-api&range=1h",
    );
    const logs = screen.getByRole("link", { name: "Alert on its logs" });
    expect(new URL(logs.getAttribute("href") ?? "", "http://x").pathname).toBe("/explore/logs");
    expect(new URL(logs.getAttribute("href") ?? "", "http://x").searchParams.get("q")).toBe(
      "service:orders-api environment:production",
    );
    expect(screen.getByRole("region", { name: "Watch it" })).toBeInTheDocument();
  });

  it("WatchBlock_Viewer_OnlyFollows", async () => {
    renderWatch(shopNodes.orders, person("Viewer"));

    expect(await screen.findByRole("button", { name: "Follow" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Add uptime check" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Alert on its logs" })).toBeNull();
  });

  it("WatchBlock_KnownDatabase_IsFollowedButNotCheckedOrAlertedHere", async () => {
    renderWatch(shopNodes.ordersDb, person("Admin"));

    expect(await screen.findByRole("button", { name: "Follow" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Add uptime check" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Alert on its logs" })).toBeNull();
  });

  it("WatchBlock_OutsideBlockOrSignedOut_OffersNothing", () => {
    const { container, unmount } = renderWatch(
      { ...shopNodes.orders, id: "external::api.stripe.com", kind: "external", href: null },
      person("Admin"),
    );
    expect(container).toBeEmptyDOMElement();
    unmount();

    expect(renderWatch(shopNodes.orders, null).container).toBeEmptyDOMElement();
  });
});
