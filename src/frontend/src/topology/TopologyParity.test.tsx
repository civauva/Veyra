import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Outlet, Route, Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../api/client";
import { api } from "../api/client";
import type { HomeAlert, HomeSnapshot, Topology } from "../api/types";
import type { ShellContext } from "../app/shellContext";
import { shopTopology } from "./testTopology";
import { TopologyMap } from "./TopologyMap";

vi.mock("../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return { ...original, api: { topology: vi.fn() } };
});

/** The shop with Shop burning twice and the way of orders-api's alert, as the server answers a path (ADR 0052). */
const burning: Topology = {
  ...shopTopology,
  groups: shopTopology.groups.map((group) => (group.id === "sys-1" ? { ...group, criticals: 2, warnings: 1 } : group)),
};

/** An open alert as the home snapshot lists it. */
function alert(n: number, block: string, severity: HomeAlert["severity"]): HomeAlert {
  const name = block.split("/")[1] ?? block;

  return { n, id: `a${n}`, block, service: name, kind: "service", name, severity } as HomeAlert;
}

/** The map inside a shell whose snapshot has two open alerts. */
function renderInShell() {
  const snapshot = {
    alerts: [
      alert(1, "service:production/orders-api", "Critical"),
      alert(2, "service:production/catalog-api", "Warning"),
    ],
  } as unknown as HomeSnapshot;
  const shell = {
    status: { snapshot, error: null, environment: "production", settled: true, choose: () => undefined },
    setScene: () => undefined,
    bar: null,
  } satisfies ShellContext;

  return render(
    <MemoryRouter>
      <Routes>
        <Route element={<Outlet context={shell} />}>
          <Route path="/" element={<TopologyMap />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.mocked(api.topology).mockImplementation((params) =>
    Promise.resolve(
      params.get("path") === "service:production:orders-api"
        ? { ...burning, path: ["service:production:shop-web", "service:production:orders-api"] }
        : burning,
    ),
  );
});

describe("TopologyMap parity with the city (ADR 0052)", () => {
  it("TopologyMap_OpenAlerts_NumberTheirBlocks", async () => {
    const { container } = renderInShell();

    await screen.findByRole("button", { name: /^orders-api,/ });
    const numbers = [...container.querySelectorAll(".topo-number")].map((one) => one.textContent);
    expect(numbers).toEqual(expect.arrayContaining(["1", "2"]));
    expect(container.querySelector(".topo-number.critical")?.textContent).toBe("1");
  });

  it("TopologyMap_FirstAlert_DrawsItsWayInRed", async () => {
    const { container } = renderInShell();

    await waitFor(() =>
      expect(
        container.querySelector('[data-edge="service:production:shop-web->service:production:orders-api"]'),
      ).toHaveClass("on-path"),
    );
    expect(vi.mocked(api.topology).mock.calls.some(([params]) => params.get("path") !== null)).toBe(true);
  });

  it("TopologyMap_Frame_SaysItsGroupsHealthOnItsHeading", async () => {
    const { container } = renderInShell();

    await screen.findByRole("button", { name: /^orders-api,/ });
    const health = container.querySelector(".topo-frame-health");
    expect(health?.textContent).toBe(" · 2 on fire · 1 glowing");
    expect(health).toHaveClass("critical");
  });
});
