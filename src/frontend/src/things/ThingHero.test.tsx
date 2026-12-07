import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";

import type { Session } from "../api/types";
import { SignedIn } from "../test/signedIn";
import { alertState } from "./heroState";
import { ThingHero } from "./ThingHero";

const person: Session = {
  id: "1",
  email: "dana@example.com",
  displayName: "Dana Kim",
  role: "Viewer",
  timeZone: "UTC",
  look: { chosen: "console", default: "forecast", mayChoose: true },
};

/** The header inside a router and a session, as every screen draws it. */
function renderHero(ui: React.ReactElement) {
  return render(
    <SignedIn session={person}>
      <MemoryRouter>{ui}</MemoryRouter>
    </SignedIn>,
  );
}

describe("ThingHero", () => {
  it("ThingHero_NameAndState_NamesTheThingWithOneStatePillBesideItThatOpensTheAlerts", () => {
    renderHero(
      <ThingHero
        kind="service"
        name="payments-gateway"
        state={{ tone: "warn", words: "Warning · 1 open", to: "/alerts?state=open&q=payments-gateway" }}
        pin="service:production:payments-gateway"
        facts={[]}
      />,
    );

    expect(screen.getByRole("heading", { level: 1, name: "payments-gateway" })).toBeInTheDocument();
    const pill = screen.getByRole("link", { name: "Warning · 1 open" });
    expect(pill).toHaveAttribute("href", "/alerts?state=open&q=payments-gateway");
    expect(pill).toHaveClass("thing-hero-state", "warn");
  });

  it("ThingHero_HealthyState_ShowsAPillThatIsNotALink", () => {
    renderHero(
      <ThingHero kind="host" name="web-01" state={{ tone: "ok", words: "Healthy" }} pin="host::web-01" facts={[]} />,
    );

    expect(screen.getByText("Healthy").closest(".thing-hero-state")).toHaveClass("ok");
    expect(screen.queryByRole("link", { name: "Healthy" })).not.toBeInTheDocument();
  });

  it("ThingHero_Facts_DropsEmptyOnesAndMarksTheAdvancedOnes", () => {
    renderHero(
      <ThingHero
        kind="container"
        name="checkout-api"
        state={null}
        pin="container::web-01/checkout-api"
        facts={[
          { icon: "globe", text: "production" },
          { icon: "tag", text: null },
          { icon: "box", text: "a91f03c2e7b4", advanced: true },
        ]}
      />,
    );

    const facts = within(screen.getByRole("list", { name: "Facts" })).getAllByRole("listitem");
    expect(facts.map((fact) => fact.textContent)).toEqual(["production", "a91f03c2e7b4"]);
    expect(facts[0]).not.toHaveClass("advanced-only");
    expect(facts[1]).toHaveClass("advanced-only");
  });

  it("ThingHero_Actions_PutsThePinFirstThenFollowThenTheKindsOwnWithOnePrimary", async () => {
    const user = userEvent.setup();
    const pause = vi.fn();
    renderHero(
      <ThingHero
        kind="check"
        name="checkout.example.com"
        state={{ tone: "ok", words: "Up" }}
        pin="check:production:7"
        facts={[]}
        actions={[
          { label: "Pause", icon: "pause", onClick: pause },
          { label: "Open logs", icon: "logs", to: "/explore/logs", advanced: true },
          { label: "Change", icon: "edit", onClick: () => undefined, primary: true },
        ]}
      />,
    );

    const actions = screen.getByRole("group", { name: "Actions" });
    const controls = Array.from(actions.querySelectorAll("button, a"));
    expect(controls.map((control) => control.textContent)).toEqual([
      "☆ Pin",
      "+ Follow",
      "?",
      "Pause",
      "Open logs",
      "Change",
    ]);
    expect(within(actions).getByRole("button", { name: "Follow" })).toHaveAttribute("aria-pressed", "false");
    expect(within(actions).getByRole("button", { name: "Change" })).toHaveClass("primary");
    expect(within(actions).getByRole("link", { name: "Open logs" })).toHaveClass("advanced-only");
    expect(within(actions).getByRole("link", { name: "Open logs" })).toHaveAttribute("href", "/explore/logs");

    await user.click(within(actions).getByRole("button", { name: "Pause" }));
    expect(pause).toHaveBeenCalledOnce();
  });

  it("ThingHero_AJob_OffersThePinButNoFollow", () => {
    renderHero(
      <ThingHero kind="job" name="nightly-billing" state={null} pin="job:production:nightly-billing" facts={[]} />,
    );

    expect(screen.getByRole("button", { name: "Pin" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Follow" })).not.toBeInTheDocument();
  });

  it("ThingHero_Tone_LightsThePictureAndTheGlowInTheStatesColour", () => {
    const { container } = renderHero(
      <ThingHero
        kind="job"
        name="Nightly billing export"
        state={{ tone: "bad", words: "Last run failed" }}
        pin="job::nightly"
        facts={[]}
      />,
    );

    expect(container.querySelector(".thing-hero")).toHaveClass("bad");
    expect(container.querySelector(".thing-hero .block-art")).toHaveClass("bad");
  });

  it("ThingHero_LineAndMore_DrawsTheLineUnderTheNameAndExtraLinesAfterTheFacts", () => {
    renderHero(
      <ThingHero
        kind="database"
        name="pg-main"
        state={null}
        pin="database::postgresql pg-main"
        line={<p>Nothing needs you.</p>}
        facts={[{ icon: "database", text: "PostgreSQL 16.4" }]}
      >
        <p>Watches the service payments-gateway</p>
      </ThingHero>,
    );

    const text = screen.getByRole("heading", { level: 1 }).closest(".thing-hero-text");
    expect(text?.textContent).toBe("pg-mainNothing needs you.PostgreSQL 16.4Watches the service payments-gateway");
  });
});

describe("alertState", () => {
  it("alertState_Alerts_IsNullUntilReadHealthyWithNoneAndTheWorstWithTheCountOtherwise", () => {
    expect(alertState(null, "web-01")).toBeNull();
    expect(alertState([], "web-01")).toEqual({ tone: "ok", words: "Healthy" });
    expect(alertState([{ severity: "Warning" }], "web-01")).toEqual({
      tone: "warn",
      words: "Warning · 1 open",
      to: "/alerts?state=open&q=web-01",
    });
    expect(alertState([{ severity: "Warning" }, { severity: "Critical" }], "web-01")?.words).toBe("Critical · 2 open");
  });

  it("alertState_OnlyAdvice_StaysHealthyAndLeadsToTheAdvice", () => {
    expect(alertState([{ severity: "Advice" }, { severity: "Advice" }], "web-01")).toEqual({
      tone: "ok",
      words: "Healthy · 2 advice",
      to: "/alerts?state=open&q=web-01",
    });
  });
});
