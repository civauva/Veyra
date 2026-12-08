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
import { AssistantMark, FigureTag } from "./AssistantMarks";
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

/** A screen with the SQL Server's entry, its marks, and the shell's icon and panel. */
function Screen() {
  useAssistantPage(sqlServerAssistant, data, thing);

  return (
    <>
      <h1>
        <AssistantMark part="state" />
        sql-prod-01
      </h1>
      <div data-assistant-figure="cpu">
        <FigureTag figure="cpu" />
        Instance CPU
      </div>
      <AssistantButton className="cn-icon" />
      <AssistantPanel />
    </>
  );
}

function renderScreen() {
  return render(
    <MemoryRouter>
      <Screen />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  resetAssistantForTests();
  localStorage.clear();
  vi.mocked(api.alertLimits).mockResolvedValue([]);
  vi.mocked(api.assistantRelated).mockResolvedValue(forViewer);
  vi.mocked(api.alertCatalog).mockResolvedValue([]);
});

describe("the Assistant", () => {
  it("opens from its one icon, says what the page answers, and reads nothing while closed", async () => {
    const user = userEvent.setup();
    renderScreen();

    expect(screen.queryByRole("complementary", { name: "Assistant" })).toBeNull();
    expect(api.assistantRelated).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Assistant" }));

    const panel = screen.getByRole("complementary", { name: "Assistant" });

    expect(within(panel).getByText("Is sql-prod-01 coping, and is its data safe?")).toBeInTheDocument();
    expect(api.assistantRelated).toHaveBeenCalledWith(thing, expect.anything());
    expect(screen.getByRole("button", { name: "Assistant" })).toHaveAttribute("aria-pressed", "true");
  });

  it("tells a person who may not act who may, and links only what the server sent", async () => {
    const user = userEvent.setup();
    renderScreen();

    await user.click(screen.getByRole("button", { name: "Assistant" }));

    const panel = screen.getByRole("complementary", { name: "Assistant" });

    await waitFor(() => expect(within(panel).getByText(/may act on it/)).toBeInTheDocument());
    expect(within(panel).getByText(/An Editor of a team that sees it/)).toBeInTheDocument();
    expect(within(panel).getByRole("link", { name: /checkout-api/ })).toHaveAttribute("href", "/services/checkout-api");
    expect(within(panel).queryByText("Admin")).toBeNull();
  });

  it("shows the numbers on the page on request, and a figure's tag beside its label", async () => {
    const user = userEvent.setup();
    renderScreen();

    await user.click(screen.getByRole("button", { name: "Assistant" }));
    expect(screen.queryByRole("button", { name: /What part 1 says/ })).toBeNull();

    await user.click(screen.getByRole("button", { name: "Show me on the page" }));

    expect(screen.getByRole("button", { name: /What part 1 says/ })).toHaveTextContent("1");
    const cpu = document.querySelector<HTMLElement>('[data-assistant-figure="cpu"]');

    expect(cpu && within(cpu).getByText("3a")).toHaveClass("as-tag");

    await user.click(screen.getByRole("button", { name: /What part 1 says/ }));

    expect(screen.getByRole("note")).toHaveTextContent("1 of 4");
  });

  it("walks only through the parts on the page, skipping one the board leaves out", async () => {
    // The screen marks parts 1 and 3 of the four; 2 and 4 are not on it, as a tile a person removed.
    function Partial() {
      useAssistantPage(sqlServerAssistant, data, thing);

      return (
        <>
          <h1>
            <AssistantMark part="state" />
            sql-prod-01
          </h1>
          <h2>
            <AssistantMark part="figures" />
            Health figures
          </h2>
          <AssistantButton className="cn-icon" />
          <AssistantPanel />
        </>
      );
    }

    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <Partial />
      </MemoryRouter>,
    );

    await user.click(screen.getByRole("button", { name: "Assistant" }));
    await user.click(screen.getByRole("button", { name: "Show me on the page" }));
    await user.click(screen.getByRole("button", { name: "Walk me through it" }));

    expect(screen.getByRole("note")).toHaveTextContent("Its state");

    await user.click(within(screen.getByRole("note")).getByRole("button", { name: /Next/ }));

    expect(screen.getByRole("note")).toHaveTextContent("Health figures");
    expect(within(screen.getByRole("note")).getByRole("button", { name: "Done" })).toBeInTheDocument();
  });

  it("skips a part whose mark is on the page but not shown, as an empty panel hidden by its setting", async () => {
    // jsdom draws nothing, so the browser's check is stood in for: a mark inside [hidden] is not shown.
    const original = Element.prototype.checkVisibility;
    Element.prototype.checkVisibility = function (this: Element) {
      return this.closest("[hidden]") === null;
    };

    function Hidden() {
      useAssistantPage(sqlServerAssistant, data, thing);

      return (
        <>
          <h1>
            <AssistantMark part="state" />
            sql-prod-01
          </h1>
          <div hidden>
            <AssistantMark part="areas" />
          </div>
          <h2>
            <AssistantMark part="figures" />
            Health figures
          </h2>
          <AssistantButton className="cn-icon" />
          <AssistantPanel />
        </>
      );
    }

    try {
      const user = userEvent.setup();
      render(
        <MemoryRouter>
          <Hidden />
        </MemoryRouter>,
      );

      await user.click(screen.getByRole("button", { name: "Assistant" }));
      await user.click(screen.getByRole("button", { name: "Show me on the page" }));
      await user.click(screen.getByRole("button", { name: "Walk me through it" }));
      await user.click(within(screen.getByRole("note")).getByRole("button", { name: /Next/ }));

      expect(screen.getByRole("note")).toHaveTextContent("Health figures");
    } finally {
      Element.prototype.checkVisibility = original;
    }
  });

  it("outlines a figure on the page while the panel points at it", async () => {
    const user = userEvent.setup();
    renderScreen();

    await user.click(screen.getByRole("button", { name: "Assistant" }));
    await user.hover(screen.getByRole("button", { name: /Instance CPU/ }));

    expect(document.querySelector('[data-assistant-figure="cpu"]')).toHaveClass("as-lit");
  });

  it("opens and closes with the key A, and Esc gives focus back to the icon", async () => {
    const user = userEvent.setup();
    renderScreen();

    await user.keyboard("a");
    const panel = screen.getByRole("complementary", { name: "Assistant" });

    await user.click(within(panel).getByRole("button", { name: "Show me on the page" }));
    await user.keyboard("{Escape}");

    expect(screen.queryByRole("complementary", { name: "Assistant" })).toBeNull();
    expect(screen.getByRole("button", { name: "Assistant" })).toHaveFocus();

    await user.keyboard("a");
    expect(screen.getByRole("complementary", { name: "Assistant" })).toBeInTheDocument();
    expect(localStorage.getItem("veyra.assistant")).toBe("open");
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
