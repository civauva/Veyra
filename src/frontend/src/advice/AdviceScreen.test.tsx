import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../api/client";
import { api } from "../api/client";
import type { AdviceQuery } from "../api/types";
import { setDisplayZone } from "../time/zone";
import { AdviceScreen } from "./AdviceScreen";
import { adviceList, indexAdvice, memoryFinding, nPlusOneAdvice } from "./testAdvice";

vi.mock("../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return {
    ...original,
    api: {
      advice: vi.fn(),
      homeEnvironments: vi.fn(() =>
        Promise.resolve({
          all: null,
          environments: [
            { name: "production", condition: "clear", errorRatio: null },
            { name: "staging", condition: "clear", errorRatio: null },
          ],
        }),
      ),
    },
  };
});

const advice = vi.mocked(api.advice);

/** The address the router is at, for a test to read after a choice. */
function Where() {
  const location = useLocation();

  return <p data-testid="address">{`${location.pathname}${location.search}`}</p>;
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route
          path="/advice"
          element={
            <>
              <AdviceScreen />
              <Where />
            </>
          }
        />
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  );
}

/** The query of the latest read. */
function lastQuery(): AdviceQuery {
  const call = advice.mock.calls.at(-1);

  if (!call) {
    throw new Error("The list was not read.");
  }

  return call[0];
}

beforeEach(() => {
  setDisplayZone("UTC");
  vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date("2026-12-07T15:00:00Z") });
  advice.mockReset();
  advice.mockResolvedValue(adviceList);
});

afterEach(() => {
  vi.useRealTimers();
  localStorage.clear();
});

describe("AdviceScreen", () => {
  it("AdviceScreen_Simple_AsksForTheTopThreeAndCountsPerThing", async () => {
    advice.mockResolvedValue({ ...adviceList, rows: adviceList.rows.slice(0, 3), total: 14 });
    renderAt("/advice");

    expect(await screen.findByText(/14 recommendations on 3 things/)).toBeInTheDocument();
    expect(screen.getByText(/The top 3 of 14/)).toBeInTheDocument();
    expect(lastQuery()).toEqual({
      sources: [],
      kind: null,
      environment: null,
      thing: null,
      sort: "impact",
      cursor: null,
      limit: 3,
    });

    const things = screen.getByRole("list", { name: "Advice per thing" });
    const sql = within(things).getByRole("link", { name: /sql-01/ });
    expect(sql).toHaveTextContent("2");
    expect(sql).toHaveAttribute("href", "/advice?thing=database%3A%3Amicrosoft.sql_server+sql-01");
    expect(screen.getByRole("button", { name: "All of them in the Advanced view" })).toBeInTheDocument();
  });

  it("AdviceScreen_Rows_KeepTheServersOrderAndOpenTheirSourceWithTheRange", async () => {
    renderAt("/advice?range=7d");

    const rows = within(await screen.findByRole("list", { name: "Recommendations" })).getAllByRole("listitem");
    expect(rows.map((row) => within(row).getAllByRole("link")[0]?.textContent)).toEqual([
      memoryFinding.title,
      indexAdvice.title,
      nPlusOneAdvice.title,
      adviceList.rows[3]?.title,
    ]);
    expect(within(rows[1] as HTMLElement).getByRole("link", { name: indexAdvice.title })).toHaveAttribute(
      "href",
      "/databases/microsoft.sql_server/sql-01/queries/0xABC?range=7d",
    );
    expect(rows[0]).toHaveClass("warn");
    expect(rows[1]).toHaveClass("advice");

    await userEvent.click(within(rows[2] as HTMLElement).getByText(/How to fix/));
    expect(screen.getByTestId("address")).toHaveTextContent(
      "/services/orders-api/routes/GET%20%2Forders%2F%7Bid%7D?range=7d",
    );
  });

  it("AdviceScreen_Filters_AreInTheAddressAndSentToTheServer", async () => {
    renderAt("/advice?range=24h");
    await screen.findByText(/4 recommendations/);

    await userEvent.click(screen.getByRole("button", { name: "Tuning advice" }));
    await waitFor(() => expect(lastQuery().sources).toEqual(["Tuning"]));
    expect(screen.getByTestId("address")).toHaveTextContent("/advice?range=24h&source=Tuning");

    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Kind" }), "database");
    await waitFor(() => expect(lastQuery().kind).toBe("database"));

    await userEvent.selectOptions(await screen.findByRole("combobox", { name: "Environment" }), "staging");
    await waitFor(() => expect(lastQuery().environment).toBe("staging"));

    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Order" }), "newest");
    await waitFor(() => expect(lastQuery().sort).toBe("newest"));
    expect(screen.getByTestId("address")).toHaveTextContent(
      "/advice?range=24h&source=Tuning&kind=database&environment=staging&sort=newest",
    );
  });

  it("AdviceScreen_ThingPicked_FiltersToItAndLeadsBackToEveryThing", async () => {
    renderAt("/advice?thing=database%3A%3Amicrosoft.sql_server+sql-01");

    await screen.findByText(/4 recommendations/);
    expect(lastQuery().thing).toBe("database::microsoft.sql_server sql-01");
    expect(screen.getByRole("link", { name: "Advice" })).toHaveAttribute("href", "/advice");
    expect(screen.getByRole("link", { name: /Open sql-01's page/ })).toHaveAttribute(
      "href",
      "/databases/microsoft.sql_server/sql-01",
    );

    await userEvent.click(screen.getByRole("button", { name: /Clear the pick/ }));
    expect(screen.getByTestId("address")).toHaveTextContent(/^\/advice$/);
  });

  it("AdviceScreen_Advanced_ShowsWhyScriptSinceAndPagesByCursor", async () => {
    localStorage.setItem("veyra.view", "advanced");
    advice.mockResolvedValueOnce({ ...adviceList, nextCursor: "c-2" }).mockResolvedValueOnce({
      ...adviceList,
      rows: [{ ...indexAdvice, id: "Tuning:more", title: "A function runs once a row" }],
      nextCursor: null,
    });
    renderAt("/advice");

    await screen.findByText(memoryFinding.why);
    expect(lastQuery().limit).toBeUndefined();
    expect(screen.getByLabelText(`The script for ${indexAdvice.title}`)).toHaveTextContent("CREATE INDEX");
    expect(screen.getByText(/since Dec 3/)).toBeInTheDocument();
    expect(screen.getByText(/back since Dec 6/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "What Tuning advice means" })).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Show more" }));
    expect(await screen.findByRole("link", { name: "A function runs once a row" })).toBeInTheDocument();
    expect(lastQuery().cursor).toBe("c-2");
    expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();
  });

  it("AdviceScreen_NoAdvice_SaysSo", async () => {
    advice.mockResolvedValue({ rows: [], things: [], total: 0, nextCursor: null });
    renderAt("/advice");

    expect(await screen.findByText(/Nothing to improve/)).toBeInTheDocument();
  });

  it("AdviceScreen_ReadFails_SaysWhy", async () => {
    advice.mockRejectedValue(new Error("The server is away."));
    renderAt("/advice");

    expect(await screen.findByRole("alert")).toHaveTextContent("The server is away.");
  });
});
