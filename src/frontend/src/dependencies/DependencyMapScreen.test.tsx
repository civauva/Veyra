import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../api/client";
import { api } from "../api/client";
import type { Session } from "../api/types";
import { SignedIn } from "../test/signedIn";
import { focusOf, shopTopology } from "../topology/testTopology";
import { DependencyMapScreen } from "./DependencyMapScreen";

vi.mock("../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return { ...original, api: { topology: vi.fn(), topologyFlow: vi.fn(), topologyMaps: vi.fn() } };
});

const admin: Session = {
  id: "1",
  email: "ana@example.com",
  displayName: "Ana",
  role: "Admin",
  timeZone: null,
  look: { chosen: null, default: "console", mayChoose: true },
};

beforeEach(() => {
  localStorage.clear();
  vi.mocked(api.topology).mockImplementation((params) => {
    const focus = params.get("focus");

    return Promise.resolve(focus ? focusOf(shopTopology, focus) : shopTopology);
  });
  vi.mocked(api.topologyMaps).mockResolvedValue([]);
});

describe("DependencyMapScreen", () => {
  it("DependencyMapScreen_BlockSelected_OffersAddToTopologyAndLeadsToTheMaps", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={["/dependencies?range=1h"]}>
        <SignedIn session={admin}>
          <DependencyMapScreen />
        </SignedIn>
      </MemoryRouter>,
    );

    expect(screen.getByRole("heading", { level: 1, name: /Dependency map/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Topology maps →" })).toHaveAttribute("href", "/topology?range=1h");
    expect(screen.queryByRole("button", { name: "+ Add to topology" })).not.toBeInTheDocument();

    await user.click(await screen.findByRole("button", { name: /^orders-api,/ }));

    expect(screen.getByRole("button", { name: "+ Add to topology" })).toBeInTheDocument();
  });
});
