import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../api/client";
import { api } from "../api/client";
import { shopCheck, uptimeList } from "../uptime/testUptime";
import { UptimeTile } from "./UptimeTile";

vi.mock("../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return { ...original, api: { uptimeChecks: vi.fn() } };
});

beforeEach(() => {
  vi.mocked(api.uptimeChecks).mockResolvedValue(uptimeList);
});

describe("UptimeTile", () => {
  it("UptimeTile_Checks_CountEachStateAndListTheDownOneFirstLinkingToIt", async () => {
    render(
      <MemoryRouter initialEntries={["/?range=24h"]}>
        <UptimeTile reading="test" />
      </MemoryRouter>,
    );

    const tile = await screen.findByRole("region", { name: "Uptime checks" });
    const [first] = await within(tile).findAllByRole("listitem");

    if (!first) {
      throw new Error("The tile lists no check.");
    }

    expect(within(tile).getByText("Down").nextSibling).toHaveTextContent("1");
    expect(first).toHaveTextContent("Shop");
    expect(first).toHaveTextContent("Down for");
    expect(within(first).getByRole("link")).toHaveAttribute("href", expect.stringContaining(`/checks/${shopCheck.id}`));
    expect(api.uptimeChecks).toHaveBeenCalledWith(expect.objectContaining({ state: null, q: "" }), expect.anything());
  });
});
