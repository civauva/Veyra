import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router";
import { describe, expect, it } from "vitest";

import { expectNoDeadMarks } from "./deadMarks";
import { RankedBars, type RankedItem } from "./RankedBars";

const items: RankedItem[] = [
  { key: "payments", label: "payments-api · POST /charges", detail: "1 call per request", value: 1180, usual: 260 },
  { key: "invoices", label: "sql-01 · Invoices by customer", detail: "12 calls per request", badge: "N+1", value: 220 },
  { key: "else", label: "Everything else", value: 30 },
];

/** The address the router is at. */
function Where() {
  const location = useLocation();

  return <p data-testid="address">{`${location.pathname}${location.search}`}</p>;
}

/** Draws the bars; "Everything else" leads nowhere. */
function draw() {
  return render(
    <MemoryRouter>
      <RankedBars
        title="Where the time goes"
        items={items}
        format={(value) => `${value} ms`}
        bar={(item) =>
          item.key === "else" ? null : { href: `/dependencies/${item.key}?range=3h`, says: "Click to open it" }
        }
      />
      <Where />
    </MemoryRouter>,
  );
}

describe("RankedBars", () => {
  it("RankedBars_Mono_DrawsTheNamesInMono", () => {
    const { container } = render(
      <MemoryRouter>
        <RankedBars title="Top wait types" items={items} format={String} bar={() => null} mono />
      </MemoryRouter>,
    );

    expect(container.querySelector(".ins-ranked")).toHaveClass("ins-ranked-mono");
  });

  it("RankedBars_Items_KeepTheServersOrderAndLeadWhereTheyStandFor", () => {
    const { container } = draw();

    const names = [...container.querySelectorAll(".ins-ranked-name b")].map((name) => name.textContent);
    expect(names).toEqual(["payments-api · POST /charges", "sql-01 · Invoices by customer", "Everything else"]);
    expect(
      screen.getByRole("link", { name: /^payments-api · POST \/charges: 1180 ms, usually 260 ms\. Click/ }),
    ).toHaveAttribute("href", "/dependencies/payments?range=3h");
    expect(screen.getAllByRole("link")).toHaveLength(2);
    expect(screen.getByText("N+1")).toBeVisible();
    expectNoDeadMarks(container);
  });

  it("RankedBars_Keyboard_ReadsEachBarAndOpensWithEnter", () => {
    draw();
    const list = screen.getByRole("group", { name: "Where the time goes: use the arrow keys to read each bar" });

    fireEvent.focus(list);
    expect(screen.getByRole("status")).toHaveTextContent("payments-api · POST /charges");
    expect(screen.getByRole("status")).toHaveTextContent("Usually260 ms");
    expect(screen.getByRole("status")).toHaveTextContent("Share83%");

    fireEvent.keyDown(list, { key: "ArrowDown" });
    fireEvent.keyDown(list, { key: "Enter" });
    expect(screen.getByTestId("address")).toHaveTextContent("/dependencies/invoices?range=3h");
  });

  it("RankedBars_ValuesOfNoWhole_LeaveTheShareOut", () => {
    render(
      <RankedBars
        title="Volumes"
        items={[
          { key: "d", label: "D:", value: 0.85 },
          { key: "l", label: "L:", value: 0.25 },
        ]}
        format={(value) => `${Math.round(value * 100)}%`}
        max={1}
        shares={false}
        bar={() => null}
      />,
    );

    fireEvent.focus(screen.getByRole("group", { name: /^Volumes/ }));
    expect(screen.getByRole("status")).toHaveTextContent("Now85%");
    expect(screen.getByRole("status")).not.toHaveTextContent("Share");
  });
});
