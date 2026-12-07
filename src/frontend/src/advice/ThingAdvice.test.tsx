import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../api/client";
import { api } from "../api/client";
import { ThingAdvice } from "./ThingAdvice";
import { indexAdvice, memoryFinding } from "./testAdvice";

vi.mock("../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return { ...original, api: { advice: vi.fn() } };
});

const advice = vi.mocked(api.advice);
const sql = "database::microsoft.sql_server sql-01";

function renderArea() {
  return render(
    <MemoryRouter initialEntries={["/databases/microsoft.sql_server/sql-01/advice?range=7d"]}>
      <div data-view={localStorage.getItem("veyra.view") ?? "simple"}>
        <ThingAdvice thing={sql} name="sql-01" />
      </div>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  advice.mockReset();
  advice.mockResolvedValue({
    rows: [memoryFinding, indexAdvice],
    things: [{ thing: sql, kind: "database", environment: "", name: "microsoft.sql_server sql-01", count: 5 }],
    total: 5,
    nextCursor: null,
  });
});

afterEach(() => localStorage.clear());

describe("ThingAdvice", () => {
  it("ThingAdvice_Thing_ListsItsRowsAndLeadsToTheScreenFilteredToIt", async () => {
    renderArea();

    const area = await screen.findByRole("region", { name: "Advice for sql-01" });
    expect(advice.mock.calls[0]?.[0]).toMatchObject({ thing: sql, sort: "impact", limit: 5 });
    expect(within(area).getByText("5 recommendations; 1 needs care.")).toBeInTheDocument();
    expect(within(area).getByRole("link", { name: indexAdvice.title })).toHaveAttribute(
      "href",
      "/databases/microsoft.sql_server/sql-01/queries/0xABC?range=7d",
    );
    // The thing's own rows do not name it again.
    expect(within(area).queryByRole("link", { name: "sql-01" })).toBeNull();
    expect(within(area).getByRole("link", { name: /All advice for sql-01 on the Advice screen/ })).toHaveAttribute(
      "href",
      "/advice?range=7d&thing=database%3A%3Amicrosoft.sql_server+sql-01",
    );
  });

  it("ThingAdvice_Advanced_AsksForEveryRowAndPages", async () => {
    localStorage.setItem("veyra.view", "advanced");
    advice.mockReset();
    advice
      .mockResolvedValueOnce({ rows: [indexAdvice], things: [], total: 2, nextCursor: "c-2" })
      .mockResolvedValueOnce({ rows: [memoryFinding], things: [], total: 2, nextCursor: null });
    renderArea();

    await screen.findByRole("link", { name: indexAdvice.title });
    expect(advice.mock.calls[0]?.[0].limit).toBeUndefined();

    await userEvent.click(screen.getByRole("button", { name: "Show more" }));
    expect(await screen.findByRole("link", { name: memoryFinding.title })).toBeInTheDocument();
  });

  it("ThingAdvice_None_SaysThereIsNothingToImprove", async () => {
    advice.mockResolvedValue({ rows: [], things: [], total: 0, nextCursor: null });
    renderArea();

    expect(await screen.findByText(/Nothing to improve on sql-01/)).toBeInTheDocument();
  });
});
