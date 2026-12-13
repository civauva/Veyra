import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../api/client";
import { api } from "../api/client";
import type { Headline, HeadlineChange, HeadlineProblem } from "../api/types";
import { checkoutHomeAlerts } from "../incidents/testIncidents";
import { SignedIn } from "../test/signedIn";
import { adminAccess, sessionWith, supportAccess } from "../users/testAccess";
import { ComingUp } from "./ComingUp";
import { HeadlineHero } from "./HeadlineHero";
import { ProblemCards } from "./ProblemCards";
import { quietHeadline } from "./testOverview";

vi.mock("../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return { ...original, api: { acknowledgeIncident: vi.fn(), alert: vi.fn() } };
});

beforeEach(() => {
  vi.mocked(api.acknowledgeIncident).mockResolvedValue(
    undefined as unknown as Awaited<ReturnType<typeof api.acknowledgeIncident>>,
  );
});

/** The blocked SQL Server's alert, the first of the checkout incident. */
const blocking = (() => {
  const [alert] = checkoutHomeAlerts;

  if (!alert) {
    throw new Error("The checkout incident has no alerts.");
  }

  return alert;
})();

/** The incident of the blocked server, led by its blocking alert, with nobody on it. */
const blockingProblem: HeadlineProblem = {
  alert: { ...blocking, severity: "Critical" },
  incidentId: "inc-51",
  incidentKey: "INC-51",
  alerts: 2,
  others: ["orders-api"],
  acknowledgedBy: null,
  acknowledgedAt: null,
};

function renderIn(node: React.ReactNode, editor = true) {
  return render(
    <MemoryRouter>
      <SignedIn session={editor ? sessionWith("Admin", adminAccess) : sessionWith("Viewer", supportAccess)}>
        {node}
      </SignedIn>
    </MemoryRouter>,
  );
}

describe("HeadlineHero", () => {
  it("HeadlineHero_Quiet_SaysAllIsHealthyAndWhyItCanBeTrusted", () => {
    renderIn(<HeadlineHero headline={quietHeadline()} environment="production" />);

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("All 14 are healthy.");
    expect(screen.getByText(/All 14 reporting · newest data 8 s ago · 6 agents up/)).toBeVisible();
    expect(screen.getByLabelText("14 of 14 healthy")).toBeVisible();
  });

  it("HeadlineHero_SomeSilent_SaysHowManyReport", () => {
    renderIn(
      <HeadlineHero
        headline={quietHeadline({
          verdict: { level: "warning", sentence: "One thing stopped reporting.", detail: null },
          trust: { reporting: 13, total: 14, newestAt: null, agentsUp: null, agents: null },
        })}
        environment={null}
      />,
    );

    expect(screen.getByText("13 of 14 reporting")).toBeVisible();
    expect(screen.getByRole("region", { name: "One thing stopped reporting." })).toHaveAttribute(
      "data-level",
      "warning",
    );
  });

  it("HeadlineHero_Changes_PinEachOnTheTimelineOpeningItsAlertOrThing", () => {
    renderIn(
      <HeadlineHero
        headline={quietHeadline({
          changes: [
            {
              at: "2026-05-12T08:00:00Z",
              kind: "opened",
              level: "critical",
              thingKind: "service",
              thing: "checkout",
              rule: "error-rate",
              alertId: "a-1",
            },
            {
              at: "2026-05-12T09:00:00Z",
              kind: "quiet",
              level: null,
              thingKind: "job",
              thing: "nightly-batch",
              rule: null,
              alertId: null,
              thingId: "job:staging:nightly-batch",
            },
          ],
        })}
        environment="production"
      />,
    );

    const since = screen.getByRole("region", { name: /Since you looked/ });
    expect(within(since).getByRole("link", { name: /checkout/ })).toHaveAttribute("href", "/alerts/a-1");
    expect(within(since).getByRole("link", { name: /nightly-batch went quiet/ })).toHaveAttribute(
      "href",
      "/jobs/nightly-batch",
    );
  });

  it("HeadlineHero_CrowdedChanges_GroupMarksAndListTheNewestAsRows", async () => {
    // Eight changes of long-named servers within ten minutes of now: one mark on the line, never eight labels.
    const crowded: HeadlineChange[] = Array.from({ length: 8 }, (_, index) => ({
      at: new Date(Date.parse("2026-05-12T09:50:00Z") + index * 60_000).toISOString(),
      kind: index % 2 === 0 ? "opened" : "resolved",
      level: index === 6 ? "critical" : "warning",
      thingKind: "database",
      thing: `microsoft-sql-server-vpower-${index}`,
      rule: "error-rate",
      alertId: `a-${index}`,
    }));
    renderIn(<HeadlineHero headline={quietHeadline({ changes: crowded })} environment="production" />);

    const since = screen.getByRole("region", { name: /Since you looked/ });
    const marks = within(since).getAllByRole("button", { name: /change/ });
    expect(marks).toHaveLength(1);
    const mark = within(since).getByRole("button", { name: /^8 changes/ });

    // The newest four are rows, newest first, each opening its alert; the rest are counted.
    const rows = within(since)
      .getAllByRole("listitem")
      .filter((row) => row.closest(".hl-changes"));
    expect(rows).toHaveLength(4);
    const [newest] = rows;
    expect(newest && within(newest).getByRole("link")).toHaveAttribute("href", "/alerts/a-7");
    expect(since).toHaveTextContent("4 earlier");

    // One trunk from the mark to its last row, and a branch into each of the other three.
    const wires = since.querySelectorAll(".hl-wires path");
    expect(wires).toHaveLength(4);
    expect(new Set([...wires].map((wire) => wire.getAttribute("data-group")))).toEqual(new Set(["0"]));

    // A click on the mark lists all of its changes.
    await userEvent.click(mark);
    expect(mark).toHaveAttribute("aria-pressed", "true");
    expect(within(since).getAllByRole("link", { name: /microsoft-sql-server/ })).toHaveLength(8);
  });

  it("HeadlineHero_Changes_DrawALineFromEachRowToItsMarkAndLightItOnHover", async () => {
    const changes: HeadlineChange[] = ["2026-05-11T19:00:00Z", "2026-05-12T03:00:00Z", "2026-05-12T09:30:00Z"].map(
      (at, index) => ({
        at,
        kind: "opened",
        level: index === 2 ? "critical" : "warning",
        thingKind: "service",
        thing: `svc-${index}`,
        rule: "error-rate",
        alertId: `c-${index}`,
      }),
    );
    const { container } = renderIn(<HeadlineHero headline={quietHeadline({ changes })} environment="production" />);

    // One line per row, coloured as its change, drawn for the eye only.
    const wires = container.querySelectorAll(".hl-wires path");
    expect(wires).toHaveLength(3);
    expect(container.querySelector(".hl-wires")).toHaveAttribute("aria-hidden", "true");
    expect(wires[0]).toHaveClass("bad");

    // Pointing at a row lights its line and its mark.
    await userEvent.hover(screen.getByRole("link", { name: /svc-0/ }));
    expect(container.querySelector(".hl-wires path.on")).toHaveAttribute("data-row", "c-0");
    expect(container.querySelectorAll(".hl-mark.on")).toHaveLength(1);
    expect(container.querySelector(".hl-mark.on")).toHaveAttribute("data-group", "0");
  });

  it("HeadlineHero_ChangesFarApart_EachKeepsItsOwnMark", () => {
    const apart: HeadlineChange[] = ["2026-05-11T19:00:00Z", "2026-05-12T03:00:00Z", "2026-05-12T09:30:00Z"].map(
      (at, index) => ({
        at,
        kind: "opened",
        level: "warning",
        thingKind: "service",
        thing: `svc-${index}`,
        rule: "error-rate",
        alertId: `b-${index}`,
      }),
    );
    renderIn(<HeadlineHero headline={quietHeadline({ changes: apart })} environment="production" />);

    const since = screen.getByRole("region", { name: /Since you looked/ });
    expect(within(since).getAllByRole("button", { name: /1 change/ })).toHaveLength(3);
  });

  it("HeadlineHero_Ring_EachThingIsAStopOfTheKeyboardOpeningIt", () => {
    renderIn(
      <HeadlineHero
        headline={quietHeadline({
          ring: {
            ...quietHeadline().ring,
            things: [
              {
                id: "service:production:checkout",
                kind: "service",
                name: "checkout",
                label: "checkout",
                detail: null,
                environment: "production",
                health: "Critical",
                silent: false,
                criticals: 1,
                warnings: 0,
                rule: null,
                area: null,
                lastSeen: null,
              },
            ] as Headline["ring"]["things"],
          },
        })}
        environment="production"
      />,
    );

    const segment = screen.getByRole("link", { name: "checkout: critical" });
    segment.focus();
    expect(segment).toHaveFocus();
    expect(segment).toHaveAttribute("href", "/services/checkout");
  });

  it("HeadlineHero_Simple_DrawsNoTimeline", () => {
    renderIn(<HeadlineHero headline={quietHeadline({ changes: null })} environment="production" />);

    expect(screen.queryByRole("region", { name: /Since you looked/ })).not.toBeInTheDocument();
  });
});

describe("ProblemCards", () => {
  it("ProblemCards_NothingOpen_DrawsNothing", () => {
    const { container } = renderIn(<ProblemCards headline={quietHeadline()} advanced={false} onChanged={() => {}} />);

    expect(container).toBeEmptyDOMElement();
  });

  it("ProblemCards_OneIncident_SaysWhatHowLongAndTheNextStep", () => {
    renderIn(
      <ProblemCards headline={quietHeadline({ problems: [blockingProblem] })} advanced={false} onChanged={() => {}} />,
    );

    const card = screen.getByRole("article");
    expect(within(card).getByText("Critical")).toBeVisible();
    expect(within(card).getByText(/^for /)).toBeVisible();
    expect(within(card).getByRole("heading", { level: 2 })).toBeVisible();
    // The next step is a sentence that opens the fix, not a row of buttons.
    expect(
      within(card)
        .getAllByRole("link")
        .some((link) => link.getAttribute("href") === `/alerts/${blocking.id}#fix`),
    ).toBe(true);
    expect(within(card).getByRole("link", { name: "orders-api" })).toHaveAttribute("href", "/incidents/inc-51");
    expect(within(card).getByText("Nobody on it")).toBeVisible();
  });

  it("ProblemCards_TakeIt_AcknowledgesTheIncidentAndReadsAgain", async () => {
    const user = userEvent.setup();
    const changed = vi.fn();
    renderIn(
      <ProblemCards headline={quietHeadline({ problems: [blockingProblem] })} advanced={false} onChanged={changed} />,
    );

    await user.click(screen.getByRole("button", { name: "Take it" }));

    expect(api.acknowledgeIncident).toHaveBeenCalledWith("inc-51");
    await vi.waitFor(() => expect(changed).toHaveBeenCalled());
  });

  it("ProblemCards_NotAnEditor_OffersNoTakeIt", () => {
    renderIn(
      <ProblemCards headline={quietHeadline({ problems: [blockingProblem] })} advanced={false} onChanged={() => {}} />,
      false,
    );

    expect(screen.queryByRole("button", { name: "Take it" })).not.toBeInTheDocument();
  });

  it("ProblemCards_Admin_LinksToTheSettingsOfTheAlertsRule", () => {
    renderIn(
      <ProblemCards headline={quietHeadline({ problems: [blockingProblem] })} advanced={false} onChanged={() => {}} />,
    );

    // Next to the warning, the rule that raised it: when it warns and when it is critical (VEY-235).
    expect(screen.getByRole("link", { name: /^Rule settings/ })).toHaveAttribute(
      "href",
      `/settings?section=Rules&rule=${encodeURIComponent(blocking.rule)}`,
    );
  });

  it("ProblemCards_NotAnAdmin_LinksToWhatTheRuleMeansInstead", () => {
    renderIn(
      <ProblemCards headline={quietHeadline({ problems: [blockingProblem] })} advanced={false} onChanged={() => {}} />,
      false,
    );

    expect(screen.queryByRole("link", { name: /^Rule settings/ })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /^The rule/ })).toHaveAttribute(
      "href",
      expect.stringMatching(new RegExp(`^/alerts/rules/${blocking.rule}`)),
    );
  });

  it("ProblemCards_Taken_SaysWhoIsOnIt", () => {
    renderIn(
      <ProblemCards
        headline={quietHeadline({
          problems: [{ ...blockingProblem, acknowledgedBy: "Ana", acknowledgedAt: "2026-05-12T09:42:00Z" }],
        })}
        advanced={false}
        onChanged={() => {}}
      />,
    );

    expect(screen.getByText(/Ana is on it/)).toBeVisible();
    expect(screen.queryByRole("button", { name: "Take it" })).not.toBeInTheDocument();
  });

  it("ProblemCards_MoreThanTwo_FoldTheRestIntoOneRow", () => {
    renderIn(
      <ProblemCards
        headline={quietHeadline({
          problems: [blockingProblem],
          rest: { count: 3, critical: 0, warning: 3, things: ["web-01", "web-02", "batch"] },
        })}
        advanced={false}
        onChanged={() => {}}
      />,
    );

    expect(screen.getByText("+ 3 more warnings")).toBeVisible();
    expect(screen.getByText("web-01 · web-02 · batch")).toBeVisible();
    expect(screen.getByRole("link", { name: "All alerts" })).toHaveAttribute("href", "/alerts");
  });
});

describe("ComingUp", () => {
  it("ComingUp_Nothing_DrawsNothing", () => {
    const { container } = renderIn(<ComingUp items={[]} />);

    expect(container).toBeEmptyDOMElement();
  });

  it("ComingUp_DiskAndCertificate_EachOpensItsHostOrCheck", () => {
    renderIn(
      <ComingUp
        items={[
          {
            kind: "disk",
            thingKind: "host",
            name: "sql-prod-01",
            environment: null,
            checkId: null,
            title: "Disk D: on sql-prod-01",
            detail: "full in about 6 days at this pace",
            days: 6,
          },
          {
            kind: "certificate",
            thingKind: "check",
            name: "shop",
            environment: "production",
            checkId: "c-1",
            title: "Certificate of shop.example.com",
            detail: "expires in 9 days",
            days: 9,
          },
        ]}
      />,
    );

    expect(screen.getByRole("link", { name: /Disk D: on sql-prod-01/ })).toHaveAttribute("href", "/hosts/sql-prod-01");
    expect(screen.getByRole("link", { name: /Certificate of shop.example.com/ })).toHaveAttribute(
      "href",
      "/checks/c-1",
    );
  });
});
