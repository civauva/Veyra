import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Link, MemoryRouter, Route, Routes, useLocation, useNavigationType } from "react-router";
import { beforeEach, describe, expect, it } from "vitest";

import { ScreenBar } from "./ScreenBar";
import { forgetWay, fromMenu, useFollowWay } from "./wayBack";

beforeEach(() => {
  localStorage.clear();
  forgetWay();
});

/** Follows the history, as the app does beside its screens. */
function Follow() {
  useFollowWay();

  return null;
}

/** The Logs screen, with a link to a service. */
function Opener() {
  return (
    <ScreenBar trail={[{ label: "Logs" }]}>
      <Link to="/services/payments-gateway">payments-gateway</Link>
    </ScreenBar>
  );
}

/** Where the router is, and how it got there. */
function Where() {
  const location = useLocation();
  const kind = useNavigationType();

  return <output data-testid="where">{`${location.pathname}${location.search} ${kind}`}</output>;
}

describe("ScreenBar", () => {
  it("says where the screen is, with links back up the trail", () => {
    render(
      <MemoryRouter>
        <ScreenBar trail={[{ label: "Metrics", to: "/metrics" }, { label: "web-01" }]} />
      </MemoryRouter>,
    );

    const trail = screen.getByRole("navigation", { name: "Where you are" });
    expect(within(trail).getByRole("link", { name: "Metrics" })).toHaveAttribute("href", "/metrics");
    expect(within(trail).getByText("web-01")).toHaveAttribute("aria-current", "page");
  });

  it("puts the screen's own controls before the view toggle, which is always last", async () => {
    const user = userEvent.setup();
    const { container } = render(
      <MemoryRouter>
        <ScreenBar trail={[{ label: "Metrics" }]} view>
          <button type="button">6h</button>
        </ScreenBar>
      </MemoryRouter>,
    );

    const tools = container.querySelector(".screen-tools");
    expect(tools?.lastElementChild).toHaveAttribute("aria-label", "View");
    expect(tools?.firstElementChild).toHaveTextContent("6h");

    await user.click(screen.getByRole("button", { name: "Advanced" }));
    expect(screen.getByRole("button", { name: "Advanced" })).toHaveAttribute("aria-pressed", "true");
  });

  it("starts the trail with where the person came from, and goes back there as it was", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={["/logs?level=error"]}>
        <Follow />
        <Routes>
          <Route path="/logs" element={<Opener />} />
          <Route
            path="/services/payments-gateway"
            element={<ScreenBar trail={[{ label: "Services", to: "/services" }, { label: "payments-gateway" }]} />}
          />
        </Routes>
        <Where />
      </MemoryRouter>,
    );

    await user.click(screen.getByRole("link", { name: "payments-gateway" }));

    const trail = screen.getByRole("navigation", { name: "Where you are" });
    const back = await within(trail).findByRole("link", { name: "Logs" });
    expect(back).toHaveAttribute("href", "/logs?level=error");
    expect(within(trail).getAllByRole("listitem")[0]).toHaveClass("came-from");

    await user.click(back);
    expect(screen.getByTestId("where")).toHaveTextContent("/logs?level=error");
    expect(screen.getByTestId("where")).toHaveTextContent("POP");
  });

  it("has no way back when the trail leads to where the person came from", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={["/services"]}>
        <Follow />
        <Routes>
          <Route
            path="/services"
            element={
              <ScreenBar trail={[{ label: "Services" }]}>
                <Link to="/services/payments-gateway">payments-gateway</Link>
              </ScreenBar>
            }
          />
          <Route
            path="/services/payments-gateway"
            element={<ScreenBar trail={[{ label: "Services", to: "/services" }, { label: "payments-gateway" }]} />}
          />
        </Routes>
      </MemoryRouter>,
    );

    await user.click(screen.getByRole("link", { name: "payments-gateway" }));

    expect(await screen.findByText("payments-gateway", { selector: "[aria-current]" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /←/ })).not.toBeInTheDocument();
  });

  it("has no way back on a page opened from the main menu", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={["/databases"]}>
        <Follow />
        <Routes>
          <Route
            path="/databases"
            element={
              <ScreenBar trail={[{ label: "Databases" }]}>
                <Link to="/" state={fromMenu}>
                  Overview
                </Link>
              </ScreenBar>
            }
          />
          <Route path="/" element={<ScreenBar trail={[{ label: "Overview" }]} />} />
        </Routes>
      </MemoryRouter>,
    );

    await user.click(screen.getByRole("link", { name: "Overview" }));

    expect(await screen.findByText("Overview", { selector: "[aria-current]" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Databases/ })).not.toBeInTheDocument();
  });

  it('folds the middle steps into a "…" that opens them, keeping the last two steps', async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={["/services/orders-api/routes/1"]}>
        <Routes>
          <Route
            path="*"
            element={
              <ScreenBar
                trail={[
                  { label: "Services", to: "/services?range=1h" },
                  { label: "orders-api", to: "/services/orders-api?range=1h" },
                  { label: "Routes", to: "/services/orders-api/routes?range=1h" },
                  { label: "POST /orders" },
                ]}
              />
            }
          />
        </Routes>
        <Where />
      </MemoryRouter>,
    );

    const trail = screen.getByRole("navigation", { name: "Where you are" });
    const steps = within(trail).getAllByRole("listitem");

    // A phone hides the folded steps and shows the "…" in their place, before the two it keeps.
    expect(steps.map((step) => step.className)).toEqual(["folds", "folds", "trail-fold", "", ""]);

    const fold = within(trail).getByRole("button", { name: "Show 2 more steps" });
    expect(fold).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    await user.click(fold);
    const menu = screen.getByRole("dialog", { name: "Steps before Routes" });
    expect(fold).toHaveAttribute("aria-expanded", "true");
    expect(
      within(menu)
        .getAllByRole("link")
        .map((link) => link.textContent),
    ).toEqual(["Services", "orders-api"]);
    expect(within(menu).getByRole("link", { name: "orders-api" })).toHaveAttribute(
      "href",
      "/services/orders-api?range=1h",
    );

    await user.click(within(menu).getByRole("link", { name: "Services" }));
    expect(screen.getByTestId("where")).toHaveTextContent("/services?range=1h");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it('closes the folded steps on Escape and gives the focus back to the "…"', async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <ScreenBar
          trail={[
            { label: "Hosts", to: "/hosts" },
            { label: "web-01", to: "/hosts/web-01" },
            { label: "Disks", to: "/hosts/web-01/disks" },
            { label: "/var" },
          ]}
        />
      </MemoryRouter>,
    );

    const fold = screen.getByRole("button", { name: "Show 2 more steps" });
    fold.focus();
    await user.keyboard("{Enter}");
    const menu = screen.getByRole("dialog", { name: "Steps before Disks" });

    // The menu follows its button, so the next Tab reaches its first step.
    await user.tab();
    expect(within(menu).getByRole("link", { name: "Hosts" })).toHaveFocus();

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(fold).toHaveFocus();
  });

  it("has nothing to fold in a trail of two steps", () => {
    render(
      <MemoryRouter>
        <ScreenBar trail={[{ label: "Metrics", to: "/metrics" }, { label: "web-01" }]} />
      </MemoryRouter>,
    );

    expect(screen.queryByRole("button", { name: /more step/ })).not.toBeInTheDocument();
  });

  it("folds every step but the screen behind the way back", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={["/logs"]}>
        <Follow />
        <Routes>
          <Route path="/logs" element={<Opener />} />
          <Route
            path="/services/payments-gateway"
            element={
              <ScreenBar
                trail={[
                  { label: "Services", to: "/services" },
                  { label: "payments-gateway", to: "/services/payments-gateway" },
                  { label: "Now" },
                ]}
              />
            }
          />
        </Routes>
      </MemoryRouter>,
    );

    await user.click(screen.getByRole("link", { name: "payments-gateway" }));

    const trail = screen.getByRole("navigation", { name: "Where you are" });
    await within(trail).findByRole("link", { name: "Logs" });
    const steps = within(trail).getAllByRole("listitem");
    expect(steps.map((step) => step.className)).toEqual(["came-from", "folds", "folds", "trail-fold", ""]);

    await user.click(within(trail).getByRole("button", { name: "Show 2 more steps" }));
    const menu = screen.getByRole("dialog", { name: "Steps before Now" });
    expect(
      within(menu)
        .getAllByRole("link")
        .map((link) => link.textContent),
    ).toEqual(["Services", "payments-gateway"]);
  });

  it("has no view toggle on a screen without views", () => {
    render(
      <MemoryRouter>
        <ScreenBar trail={[{ label: "Ingestion keys" }]} />
      </MemoryRouter>,
    );

    expect(screen.queryByRole("group", { name: "View" })).not.toBeInTheDocument();
  });
});
