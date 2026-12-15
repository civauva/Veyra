import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../api/client";
import { api } from "../api/client";
import type { AssistantRelated } from "../api/types";
import { sqlServerAssistant, type SqlServerPage } from "../looks/console/database/ConsoleDatabase.assistant";
import { serverOverview } from "../metrics/database/testServerOverview";
import { AssistantButton } from "./AssistantButton";
import { FigureTag } from "./AssistantMarks";
import type { AssistantEntry } from "./entry";
import { AssistantPanel } from "./AssistantPanel";
import { assistantActions, resetAssistantForTests, useAssistantPage } from "./assistantStore";

vi.mock("../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return {
    ...original,
    api: {
      alertLimits: vi.fn(),
      assistantRelated: vi.fn(),
      alertCatalog: vi.fn(),
    },
  };
});

const thing = "database::microsoft.sql_server sql-prod-01";

const data: SqlServerPage = { server: "sql-prod-01", overview: serverOverview, alerts: [] };

/** What a Viewer is sent: no Admin links, and a fix they may not act on. */
const forViewer: AssistantRelated = {
  related: [
    { label: "checkout-api", href: "/services/checkout-api", why: "Calls it, 12 a second", count: null, needs: null },
  ],
  fixes: [
    {
      alert: "a1",
      rule: "db-backup-age",
      part: "orders",
      title: "sql-prod-01: orders has had no full backup for 30 h",
      severity: "Warning",
      mayAct: false,
      who: "An Editor of a team that sees it, or an Admin",
    },
  ],
};

/** Which of the SQL Server's parts a screen marks; the rest are not on it, as a tile a person removed. */
type Marked = Partial<Record<"state" | "areas" | "figures" | "performance", "shown" | "hidden">>;

const allParts: Marked = { state: "shown", areas: "shown", figures: "shown", performance: "shown" };

/** A screen with the SQL Server's entry, the parts it marks, and the shell's icon and panel. */
function Screen({ about = thing, parts = allParts }: { about?: string | null; parts?: Marked }) {
  useAssistantPage(sqlServerAssistant, data, about);

  return (
    <>
      {Object.entries(parts).map(([id, how]) => (
        <section key={id} data-assistant-part={id} hidden={how === "hidden"}>
          <h2>{id}</h2>
          {id === "figures" && (
            <div data-assistant-figure="cpu">
              <FigureTag figure="cpu" />
              Instance CPU
            </div>
          )}
        </section>
      ))}
      <AssistantButton className="cn-icon" />
      <AssistantPanel />
    </>
  );
}

function renderScreen(about: string | null = thing, parts: Marked = allParts) {
  return render(
    <MemoryRouter>
      <Screen about={about} parts={parts} />
    </MemoryRouter>,
  );
}

/** Opens the panel by its icon and returns it. */
async function openPanel(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: "Assistant" }));

  return screen.getByRole("complementary", { name: "Assistant" });
}

beforeEach(() => {
  resetAssistantForTests();
  localStorage.clear();
  vi.mocked(api.alertLimits).mockResolvedValue([]);
  vi.mocked(api.assistantRelated).mockResolvedValue(forViewer);
  vi.mocked(api.alertCatalog).mockResolvedValue([]);
});

describe("the Assistant", () => {
  it("opens from its one icon, names the page and what it is for, and reads nothing while closed", async () => {
    const user = userEvent.setup();
    renderScreen();

    expect(screen.queryByRole("complementary", { name: "Assistant" })).toBeNull();
    expect(api.assistantRelated).not.toHaveBeenCalled();

    const panel = await openPanel(user);
    const intro = within(panel).getByRole("region", { name: "This page" });

    expect(within(panel).getByRole("heading", { level: 2, name: "SQL Server" })).toBeInTheDocument();
    expect(intro).toHaveTextContent("How one database server copes");
    expect(intro).toHaveTextContent("Is sql-prod-01 coping, and is its data safe?");
    expect(api.assistantRelated).toHaveBeenCalledWith(thing, expect.anything());
    expect(screen.getByRole("button", { name: "Assistant" })).toHaveAttribute("aria-pressed", "true");
  });

  it("says in one line how the page stands right now, and keeps the figures' reading under More", async () => {
    const user = userEvent.setup();
    renderScreen();

    const panel = await openPanel(user);

    expect(within(panel).getByRole("region", { name: "Right now" })).toHaveTextContent(/Coping|Close to a limit/);
    expect(within(panel).queryByRole("button", { name: /Instance CPU/ })).toBeNull();

    await user.click(within(panel).getByRole("button", { name: /More about this page/ }));

    expect(within(panel).getByRole("button", { name: /Instance CPU/ })).toHaveTextContent("4a");
  });

  it("lists the parts in order, each with its number, name, and what it shows", async () => {
    const user = userEvent.setup();
    renderScreen();

    const panel = await openPanel(user);
    const list = within(panel).getByRole("list", { name: /Its parts/ });
    // A part is marked missing once the panel has measured the page, which may come a moment after it opens.
    await waitFor(() => expect(within(list).getByText(/not on the page now/)).toBeInTheDocument());
    const parts = within(list).getAllByRole("button");

    expect(parts.map((part) => part.querySelector("b")?.textContent)).toEqual([
      "1. Its state, and what needs you",
      "2. Its areas",
      "3. What needs you · not on the page now",
      "4. Health figures",
      "5. Performance over the range",
    ]);
    expect(parts[0]).toHaveTextContent("The pill says how the server is");
    expect(parts[0]?.querySelector(".as-part-icon")).not.toBeNull();
  });

  it("draws the page in small with each part on it, numbered as in the list", async () => {
    const user = userEvent.setup();
    renderScreen();

    await openPanel(user);

    await waitFor(() => expect(document.querySelector("[data-assistant-map]")).not.toBeNull());
    const drawn = [...document.querySelectorAll("[data-assistant-map] [data-part]")];

    expect(drawn.map((part) => [part.getAttribute("data-part"), part.textContent])).toEqual([
      ["state", "1"],
      ["areas", "2"],
      // What needs you is not on this page, as no alert is open, so the map leaves out its number 3.
      ["figures", "4"],
      ["performance", "5"],
    ]);
  });

  it("outlines a part on the page in its colour and number while the list points at it", async () => {
    const user = userEvent.setup();
    renderScreen();

    const panel = await openPanel(user);
    await user.hover(within(panel).getByRole("button", { name: /Health figures/ }));

    const figures = document.querySelector<HTMLElement>('[data-assistant-part="figures"]');

    expect(figures).toHaveClass("as-lit");
    expect(figures?.dataset.assistantNumber).toBe("4");
    expect(figures?.style.getPropertyValue("--as-part")).not.toBe("");

    await user.unhover(within(panel).getByRole("button", { name: /Health figures/ }));

    expect(figures).not.toHaveClass("as-lit");
    expect(figures?.dataset.assistantNumber).toBeUndefined();
  });

  it("walks through the parts on the page, skipping one the board leaves out, there and back", async () => {
    const user = userEvent.setup();
    renderScreen(thing, { state: "shown", figures: "shown" });

    const panel = await openPanel(user);
    await user.click(within(panel).getByRole("button", { name: "Walk me through it" }));

    const walk = within(panel).getByRole("region", { name: "Walk-through" });

    expect(walk).toHaveTextContent("1 of 5");
    expect(walk).toHaveTextContent("Its state");
    expect(document.querySelector('[data-assistant-part="state"]')).toHaveClass("as-lit");
    expect(within(walk).getByRole("button", { name: /Back/ })).toBeDisabled();

    await user.click(within(walk).getByRole("button", { name: /Next/ }));

    expect(walk).toHaveTextContent("Health figures");
    expect(within(walk).getByRole("button", { name: "Done" })).toBeInTheDocument();

    await user.click(within(walk).getByRole("button", { name: /Back/ }));
    expect(walk).toHaveTextContent("Its state");

    await user.click(within(walk).getByRole("button", { name: /Next/ }));
    await user.click(within(walk).getByRole("button", { name: "Done" }));

    expect(within(panel).queryByRole("region", { name: "Walk-through" })).toBeNull();
    expect(within(panel).getByRole("button", { name: /Its areas/ })).toBeDisabled();
  });

  it("skips a part that is on the page but not shown, as an empty panel hidden by its setting", async () => {
    // jsdom draws nothing, so the browser's check is stood in for: a part inside [hidden] is not shown.
    const original = Element.prototype.checkVisibility;
    Element.prototype.checkVisibility = function (this: Element) {
      return this.closest("[hidden]") === null;
    };

    try {
      const user = userEvent.setup();
      renderScreen(thing, { state: "shown", areas: "hidden", figures: "shown" });

      const panel = await openPanel(user);
      await user.click(within(panel).getByRole("button", { name: "Walk me through it" }));
      const walk = within(panel).getByRole("region", { name: "Walk-through" });
      await user.click(within(walk).getByRole("button", { name: /Next/ }));

      expect(walk).toHaveTextContent("Health figures");
    } finally {
      Element.prototype.checkVisibility = original;
    }
  });

  it("starts at the part the Right now line names, by its number", async () => {
    const entry: AssistantEntry<number> = {
      route: "alerts",
      name: "Alerts",
      purpose: "Every alert.",
      parts: [
        { id: "filters", title: "Filters", says: "Narrow the list.", icon: "filter" },
        { id: "list", title: "The alerts", says: "Worst first.", icon: "list" },
      ],
      read: (critical) => ({
        verdict: { headline: `${critical} critical.`, text: "Start with the list.", tone: "bad" },
        start: "list",
      }),
      more: { flow: [], terms: [], guide: "" },
    };

    function Alerts() {
      useAssistantPage(entry, 3, null);

      return (
        <>
          <div data-assistant-part="filters" />
          <div data-assistant-part="list" />
          <AssistantButton className="cn-icon" />
          <AssistantPanel />
        </>
      );
    }

    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <Alerts />
      </MemoryRouter>,
    );

    const panel = await openPanel(user);
    const now = within(panel).getByRole("region", { name: "Right now" });

    expect(now).toHaveTextContent("3 critical.");
    await user.click(within(now).getByRole("button", { name: "Start at 2" }));

    expect(within(panel).getByRole("region", { name: "Walk-through" })).toHaveTextContent("The alerts");
  });

  it("tells a person who may not act who may, and links only what the server sent, under More", async () => {
    const user = userEvent.setup();
    renderScreen();

    const panel = await openPanel(user);
    await user.click(within(panel).getByRole("button", { name: /More about this page/ }));

    await waitFor(() => expect(within(panel).getByText(/may act on it/)).toBeInTheDocument());
    expect(within(panel).getByText(/An Editor of a team that sees it/)).toBeInTheDocument();
    expect(within(panel).getByRole("link", { name: /checkout-api/ })).toHaveAttribute("href", "/services/checkout-api");
    expect(within(panel).queryByText("Admin")).toBeNull();
  });

  it("outlines a figure on the page, with its tag, while More points at it", async () => {
    const user = userEvent.setup();
    renderScreen();

    const panel = await openPanel(user);
    await user.click(within(panel).getByRole("button", { name: /More about this page/ }));
    await user.hover(within(panel).getByRole("button", { name: /Instance CPU/ }));

    const cpu = document.querySelector<HTMLElement>('[data-assistant-figure="cpu"]');

    expect(cpu).toHaveClass("as-lit");
    expect(cpu && within(cpu).getByText("4a")).toHaveClass("as-tag");
  });

  it("opens and closes with the key A, and Esc gives focus back to the icon", async () => {
    const user = userEvent.setup();
    renderScreen();

    await user.keyboard("a");
    const panel = screen.getByRole("complementary", { name: "Assistant" });

    within(panel).getByRole("button", { name: "Walk me through it" }).focus();
    await user.keyboard("{Escape}");

    expect(screen.queryByRole("complementary", { name: "Assistant" })).toBeNull();
    expect(screen.getByRole("button", { name: "Assistant" })).toHaveFocus();

    await user.keyboard("a");
    expect(screen.getByRole("complementary", { name: "Assistant" })).toBeInTheDocument();
    expect(localStorage.getItem("veyra.assistant")).toBe("open");
  });

  it("leaves out what to do and what is related on a page about no single thing, instead of reading for ever", async () => {
    const user = userEvent.setup();
    renderScreen(null);

    const panel = await openPanel(user);
    await user.click(within(panel).getByRole("button", { name: /More about this page/ }));

    expect(within(panel).queryByText(/Reading…/)).toBeNull();
    expect(within(panel).queryByText("What to do")).toBeNull();
    expect(within(panel).queryByText("Related")).toBeNull();
    expect(api.assistantRelated).not.toHaveBeenCalled();
  });

  it("says when a page has no entry yet", () => {
    act(() => assistantActions.setOpen(true));
    render(
      <MemoryRouter>
        <AssistantPanel />
      </MemoryRouter>,
    );

    expect(screen.getByText(/does not explain this page yet/)).toBeInTheDocument();
  });
});
