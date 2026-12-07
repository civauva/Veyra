import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";

import { ApiError } from "../api/client";
import type { Session, ThingSummary } from "../api/types";
import { SignedIn } from "../test/signedIn";
import { AreaStrip, openArea, PinButton, ThingLine, type AreaChoice } from "./ThingParts";

const person: Session = {
  id: "1",
  email: "dana@example.com",
  displayName: "Dana Kim",
  role: "Viewer",
  timeZone: "UTC",
  look: { chosen: "console", default: "forecast", mayChoose: true },
};

const areas: AreaChoice[] = [
  { id: "now", label: "Now" },
  { id: "routes", label: "Routes" },
  { id: "runtime", label: "Runtime", advanced: true },
  { id: "logs", label: "Logs" },
];

const summary: ThingSummary = {
  kind: "service",
  name: "Orders.API",
  environment: "production",
  health: "Critical",
  criticals: 2,
  warnings: 1,
  areas: [
    { area: "now", health: "Ok", alerts: 0 },
    { area: "routes", health: "Critical", alerts: 3 },
    { area: "logs", health: "Ok", alerts: 0 },
    { area: "runtime", health: "Ok", alerts: 0 },
  ],
};

const pathOf = (area: string) => (area === "now" ? "/services/Orders.API" : `/services/Orders.API/${area}`);

describe("AreaStrip", () => {
  it("AreaStrip_Summary_PutsNowFirstThenTheServersOrderAndMarksTheOpenOne", () => {
    render(
      <MemoryRouter initialEntries={["/services/Orders.API/routes?range=24h"]}>
        <AreaStrip areas={areas} open="routes" summary={summary} pathOf={pathOf} />
      </MemoryRouter>,
    );

    const links = screen.getAllByRole("link");
    expect(links.map((link) => link.textContent)).toEqual(["Now", "Routes3", "Logs", "Runtime"]);
    expect(screen.getByRole("link", { name: /Routes/ })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: /Routes/ })).toHaveAccessibleDescription("critical, 3 open alerts");
    expect(screen.getByRole("link", { name: "Logs" })).toHaveAttribute("href", "/services/Orders.API/logs?range=24h");
    expect(screen.getByRole("link", { name: "Runtime" }).closest("li")).toHaveClass("advanced-only");
  });

  it("AreaStrip_AdviceOnAnArea_DrawsABlueDotAndSaysAdvice", () => {
    const advised: ThingSummary = {
      ...summary,
      health: "Ok",
      criticals: 0,
      warnings: 0,
      areas: [{ area: "routes", health: "Advice", alerts: 1 }],
    };

    render(
      <MemoryRouter>
        <AreaStrip areas={areas} open="now" summary={advised} pathOf={pathOf} />
      </MemoryRouter>,
    );

    const routes = screen.getByRole("link", { name: /Routes/ });
    expect(routes).toHaveAccessibleDescription("advice, 1 open alert");
    expect(routes.querySelector(".thing-dot")).toHaveClass("advice");
  });

  it("AreaStrip_SummaryListsAdvice_AddsTheAdviceAreaWithABlueDotAndItsCount", () => {
    // ADR 0067: a thing's page has an Advice area only when it has advice, counted in the strip.
    const advised: ThingSummary = {
      ...summary,
      areas: [...summary.areas, { area: "advice", health: "Advice", alerts: 5 }],
    };

    render(
      <MemoryRouter initialEntries={["/services/Orders.API?range=7d"]}>
        <AreaStrip areas={areas} open="now" summary={advised} pathOf={pathOf} />
      </MemoryRouter>,
    );

    const advice = screen.getByRole("link", { name: /Advice/ });
    expect(advice).toHaveTextContent("Advice5");
    expect(advice).toHaveAttribute("href", "/services/Orders.API/advice?range=7d");
    expect(advice).toHaveAccessibleDescription("5 recommendations");
    expect(advice.querySelector(".thing-dot")).toHaveClass("advice");
    expect(advice.querySelector(".thing-count")).toHaveClass("advice");
  });

  it("AreaStrip_NoAdvice_LeavesTheAdviceAreaOut", () => {
    render(
      <MemoryRouter>
        <AreaStrip areas={areas} open="now" summary={summary} pathOf={pathOf} />
      </MemoryRouter>,
    );

    expect(screen.queryByRole("link", { name: /Advice/ })).toBeNull();
  });

  it("AreaStrip_AdviceOpenBeforeTheSummary_KeepsTheAdviceAreaMarked", () => {
    render(
      <MemoryRouter>
        <AreaStrip areas={areas} open="advice" summary={null} pathOf={pathOf} />
      </MemoryRouter>,
    );

    expect(screen.getByRole("link", { name: "Advice" })).toHaveAttribute("aria-current", "page");
  });

  it("openArea_Advice_OpensOnEveryKindsPage", () => {
    expect(openArea(areas, "advice")).toEqual({ id: "advice", label: "Advice" });
    expect(openArea(areas, "nowhere").id).toBe("now");
  });

  it("AreaStrip_BeforeTheSummary_ListsTheAreasInTheirOwnOrder", () => {
    render(
      <MemoryRouter>
        <AreaStrip areas={areas} open="now" summary={null} pathOf={pathOf} />
      </MemoryRouter>,
    );

    expect(screen.getAllByRole("link").map((link) => link.textContent)).toEqual(["Now", "Routes", "Runtime", "Logs"]);
  });
});

describe("ThingLine", () => {
  it("ThingLine_OpenAlerts_SaysHowManyNeedYouAndLeadsToTheWorstArea", () => {
    render(
      <MemoryRouter>
        <ThingLine summary={summary} pathOf={pathOf} />
      </MemoryRouter>,
    );

    expect(screen.getByRole("link", { name: "2 critical and 1 warning need you" })).toHaveAttribute(
      "href",
      "/services/Orders.API/routes",
    );
  });

  it("ThingLine_NothingOpen_SaysSo", () => {
    render(
      <MemoryRouter>
        <ThingLine summary={{ ...summary, health: "Ok", criticals: 0, warnings: 0, areas: [] }} pathOf={pathOf} />
      </MemoryRouter>,
    );

    expect(screen.getByText("Nothing needs you")).toBeVisible();
  });

  it("ThingLine_NothingOpenButThePageSaysItFails_SaysNothing", () => {
    render(
      <MemoryRouter>
        <ThingLine
          summary={{ ...summary, health: "Ok", criticals: 0, warnings: 0, areas: [] }}
          pathOf={pathOf}
          failing
        />
      </MemoryRouter>,
    );

    expect(screen.queryByText("Nothing needs you")).not.toBeInTheDocument();
  });
});

describe("PinButton", () => {
  it("PinButton_NotPinned_PinsTheThing", async () => {
    const setPinned = vi.fn(() => Promise.resolve());
    render(
      <SignedIn session={person} actions={{ setPinned }}>
        <PinButton id="service:production:Orders.API" />
      </SignedIn>,
    );

    await userEvent.click(screen.getByRole("button", { name: "Pin" }));

    expect(setPinned).toHaveBeenCalledWith("service:production:Orders.API", true);
  });

  it("PinButton_Pinned_SaysSoAndUnpins", async () => {
    const setPinned = vi.fn(() => Promise.resolve());
    render(
      <SignedIn session={{ ...person, pins: ["service:production:Orders.API"] }} actions={{ setPinned }}>
        <PinButton id="service:production:Orders.API" />
      </SignedIn>,
    );

    const button = screen.getByRole("button", { name: "Pinned" });
    expect(button).toHaveAttribute("aria-pressed", "true");

    await userEvent.click(button);

    expect(setPinned).toHaveBeenCalledWith("service:production:Orders.API", false);
  });

  it("PinButton_ServerRefuses_SaysWhy", async () => {
    const setPinned = vi.fn(() => Promise.reject(new ApiError(409, "Ten things are pinned already.")));
    render(
      <SignedIn session={person} actions={{ setPinned }}>
        <PinButton id="service:production:Orders.API" />
      </SignedIn>,
    );

    await userEvent.click(screen.getByRole("button", { name: "Pin" }));

    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Ten things are pinned already."));
  });
});
