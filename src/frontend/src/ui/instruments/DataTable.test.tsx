import { fireEvent, render, renderHook, screen, act } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter, useLocation } from "react-router";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { DataTable, readSort, useSortParam, writeSort, type TableColumn } from "./DataTable";
import { expectNoDeadMarks } from "./deadMarks";

/** One route of the table. */
interface Route {
  name: string;
  calls: number;
  p95: number;
}

const routes: Route[] = [
  { name: "POST /orders", calls: 1240, p95: 1840 },
  { name: "GET /health", calls: 60, p95: 4 },
  { name: "GET /orders/{id}", calls: 3900, p95: 120 },
];

const columns: TableColumn<Route>[] = [
  { key: "route", title: "Route", cell: (route) => route.name, firstDirection: "asc" },
  { key: "calls", title: "Calls/min", cell: (route) => route.calls, align: "end", priority: 2 },
  { key: "p95", title: "p95", cell: (route) => `${route.p95} ms`, align: "end", priority: 3 },
];

/** The address the router is at. */
function Where() {
  const location = useLocation();

  return <p data-testid="address">{`${location.pathname}${location.search}`}</p>;
}

/** Draws the table; the health check leads nowhere. */
function draw(onSort = vi.fn()) {
  return render(
    <MemoryRouter initialEntries={["/services/orders-api/routes?range=3h"]}>
      <DataTable
        label="All routes"
        columns={columns}
        rows={routes}
        rowKey={(route) => route.name}
        row={(route) =>
          route.name === "GET /health"
            ? null
            : {
                href: `/services/orders-api/routes/${encodeURIComponent(route.name)}?range=3h`,
                says: "Click to open the route",
              }
        }
        sort={{ key: "p95", direction: "desc" }}
        onSort={onSort}
      />
      <Where />
    </MemoryRouter>,
  );
}

describe("DataTable", () => {
  it("DataTable_Rows_KeepTheServersOrderAndOnlyRowsThatLeadAreLinks", () => {
    const { container } = draw();

    const cells = screen.getAllByRole("cell").filter((cell) => cell.getAttribute("data-priority") === "1");
    expect(cells.map((cell) => cell.textContent)).toEqual(["POST /orders", "GET /health", "GET /orders/{id}"]);
    expect(screen.getAllByRole("link")).toHaveLength(2);
    expect(screen.getByRole("columnheader", { name: /p95/ })).toHaveAttribute("aria-sort", "descending");
    expect(screen.getByRole("columnheader", { name: /Calls/ })).toHaveAttribute("data-priority", "2");
    expectNoDeadMarks(container);
  });

  it("DataTable_Heading_AsksTheServerForItsOrder", () => {
    const sorted = vi.fn();
    draw(sorted);

    fireEvent.click(screen.getByRole("button", { name: /p95/ }));
    fireEvent.click(screen.getByRole("button", { name: /Route/ }));
    fireEvent.click(screen.getByRole("button", { name: /Calls/ }));

    expect(sorted.mock.calls.map((call) => call[0])).toEqual([
      { key: "p95", direction: "asc" },
      { key: "route", direction: "asc" },
      { key: "calls", direction: "desc" },
    ]);
  });

  it("DataTable_RowClickAndKeyboard_OpenTheItemsPage", async () => {
    const user = userEvent.setup();
    const address = "/services/orders-api/routes/GET%20%2Forders%2F%7Bid%7D?range=3h";
    const { unmount } = draw();

    fireEvent.click(screen.getAllByRole("row")[3]?.querySelectorAll("td")[2] as HTMLElement);
    expect(screen.getByTestId("address")).toHaveTextContent(address);
    unmount();

    // The keyboard reaches the same row: the rows are one Tab stop, the arrows move to the row, Enter opens it.
    draw();
    const links = screen.getAllByRole("link");
    const target = links.findIndex((link) => link.getAttribute("href") === address);
    (links[0] as HTMLElement).focus();
    await user.keyboard("{ArrowDown}".repeat(target));
    expect(links[target]).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(screen.getByTestId("address")).toHaveTextContent(address);
  });

  it("DataTable_Arrows_MoveBetweenRowLinksAsOneTabStop", () => {
    draw();
    const [first, second] = screen.getAllByRole("link");

    expect(first).toHaveAttribute("tabindex", "0");
    expect(second).toHaveAttribute("tabindex", "-1");
    (first as HTMLElement).focus();
    fireEvent.keyDown(first as HTMLElement, { key: "ArrowDown" });
    expect(second).toHaveFocus();

    fireEvent.keyDown(second as HTMLElement, { key: "Escape" });
    expect(second).not.toHaveFocus();
  });
});

describe("useSortParam", () => {
  it("useSortParam_SetSort_KeepsTheOrderInTheAddress", () => {
    const wrapper = ({ children }: { children: ReactNode }) => (
      <MemoryRouter initialEntries={["/routes?range=3h&sort=calls.asc"]}>
        {children}
        <Where />
      </MemoryRouter>
    );
    const { result } = renderHook(() => useSortParam(), { wrapper });

    expect(result.current.sort).toEqual({ key: "calls", direction: "asc" });
    expect(result.current.sortHref({ key: "p95", direction: "desc" })).toBe("?range=3h&sort=p95.desc");

    act(() => result.current.setSort({ key: "p95", direction: "desc" }));
    expect(result.current.sort).toEqual({ key: "p95", direction: "desc" });
  });

  it("DataTable_RowIdAndTone_MarkTheRowsALinkOrAnAlertPointsAt", () => {
    render(
      <DataTable
        label="Containers"
        columns={columns}
        rows={routes}
        rowKey={(route) => route.name}
        row={() => null}
        sort={null}
        rowId={(route) => `route-${route.calls}`}
        rowClass={(route) => (route.p95 > 1000 ? "warning" : undefined)}
      />,
    );

    const slow = screen.getByRole("row", { name: /POST \/orders/ });
    expect(slow).toHaveAttribute("id", "route-1240");
    expect(slow).toHaveClass("warning");
    expect(screen.getByRole("row", { name: /GET \/health/ })).not.toHaveClass("warning");
  });

  it("readSort_Nonsense_IsNoOrder", () => {
    expect(readSort("p95")).toBeNull();
    expect(readSort(writeSort({ key: "p95.x", direction: "asc" }))).toEqual({ key: "p95.x", direction: "asc" });
  });
});
