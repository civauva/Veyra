import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../api/client";
import { api, ApiError } from "../api/client";
import { SessionProvider } from "../session/SessionProvider";
import { LogRuleScreen } from "./LogRuleScreen";
import { billingRule, billingWindows } from "./testLogRules";

vi.mock("../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return {
    ...original,
    api: {
      setupStatus: vi.fn(),
      currentSession: vi.fn(),
      homeEnvironments: vi.fn(),
      listChannels: vi.fn(),
      logRules: vi.fn(),
      logRule: vi.fn(),
      createLogRule: vi.fn(),
      updateLogRule: vi.fn(),
      deleteLogRule: vi.fn(),
      logWindows: vi.fn(),
    },
  };
});

const saved = billingRule;
const windows = billingWindows;

/** The address the router is at, for a test to read after a save moves it. */
function Where() {
  const location = useLocation();

  return <p data-testid="address">{location.pathname}</p>;
}

function renderAt(path: string) {
  return render(
    <SessionProvider>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route
            path="/alerts/log-rules/:id"
            element={
              <>
                <LogRuleScreen />
                <Where />
              </>
            }
          />
          <Route path="/alerts" element={<Where />} />
        </Routes>
      </MemoryRouter>
    </SessionProvider>,
  );
}

/** The query's box; its label also names the question mark beside it. */
function queryBox() {
  return screen.getAllByLabelText(/^Query/).find((element) => element.tagName === "TEXTAREA");
}

function signedInAs(role: "Admin" | "Editor" | "Viewer") {
  vi.mocked(api.currentSession).mockResolvedValue({
    id: "1",
    email: "person@example.com",
    displayName: "Ana Admin",
    role,
    timeZone: null,
    look: { chosen: null, default: "console", mayChoose: true },
  });
}

beforeEach(() => {
  vi.mocked(api.setupStatus).mockResolvedValue({ required: false });
  signedInAs("Editor");
  vi.mocked(api.homeEnvironments).mockResolvedValue({ environments: [{ name: "production" }] } as never);
  vi.mocked(api.listChannels).mockResolvedValue({ channels: [] } as never);
  vi.mocked(api.logRules).mockResolvedValue({ rules: [saved], limit: 200 });
  vi.mocked(api.logRule).mockResolvedValue(saved);
  vi.mocked(api.logWindows).mockResolvedValue(windows);
  vi.mocked(api.createLogRule).mockReset();
  vi.mocked(api.updateLogRule).mockReset();
});

describe("LogRuleScreen", () => {
  it("LogRuleScreen_OpenedFromExplore_StartsFromTheQueryAndPreviewsTheLastDay", async () => {
    renderAt("/alerts/log-rules/new?q=service%3Abilling%20AND%20level%3E%3Derror&environment=production");

    expect(await screen.findByRole("heading", { level: 1, name: "New alert rule from a log query" })).toBeVisible();
    expect(queryBox()).toHaveValue("service:billing AND level>=error");
    // The one service the query names is what the rule is on.
    expect(screen.getByPlaceholderText("billing")).toHaveValue("billing");

    await waitFor(
      () =>
        expect(api.logWindows).toHaveBeenCalledWith(
          expect.objectContaining({
            q: "service:billing AND level>=error",
            environment: "production",
            windowMinutes: 5,
            comparison: "above",
            threshold: 5,
          }),
          expect.anything(),
        ),
      { timeout: 2000 },
    );
    expect(await screen.findByText("It would have fired once")).toBeVisible();
    expect(screen.getByText(/2 of 200 rules/)).toBeInTheDocument();
  });

  it("LogRuleScreen_Saved_CreatesTheRuleAndMovesToItsAddress", async () => {
    vi.mocked(api.createLogRule).mockResolvedValue(saved);
    renderAt("/alerts/log-rules/new?q=service%3Abilling&environment=production");

    fireEvent.change(await screen.findByLabelText("Name"), { target: { value: "Billing charges failing" } });
    fireEvent.change(screen.getByLabelText(/^What it means/), { target: { value: "Customers cannot pay." } });
    fireEvent.change(screen.getByLabelText(/^How to fix it/), { target: { value: "Check the provider." } });
    fireEvent.click(screen.getByRole("button", { name: "Save rule" }));

    await waitFor(() =>
      expect(api.createLogRule).toHaveBeenCalledWith(
        expect.objectContaining({
          name: "Billing charges failing",
          query: "service:billing",
          environment: "production",
          subjectKind: "service",
          subjectName: "billing",
          meaning: "Customers cannot pay.",
          fix: "Check the provider.",
          severity: "warning",
        }),
      ),
    );
    await waitFor(() => expect(screen.getByTestId("address")).toHaveTextContent(`/alerts/log-rules/${saved.id}`));
    expect(await screen.findByRole("status")).toHaveTextContent("Saved.");
  });

  it("LogRuleScreen_ServerRefusesAField_SaysWhyUnderIt", async () => {
    vi.mocked(api.createLogRule).mockRejectedValue(
      new ApiError(400, "One or more validation errors occurred.", {
        errors: { Query: ["The query does not parse: at 9, a term is missing."] },
      }),
    );
    renderAt("/alerts/log-rules/new?q=service%3A");

    fireEvent.click(await screen.findByRole("button", { name: "Save rule" }));

    expect(await screen.findByText("The query does not parse: at 9, a term is missing.")).toBeVisible();
    expect(queryBox()).toHaveAttribute("aria-invalid", "true");
  });

  it("LogRuleScreen_Viewer_ReadsTheRuleWithoutChangingIt", async () => {
    signedInAs("Viewer");
    renderAt(`/alerts/log-rules/${saved.id}`);

    expect(await screen.findByRole("heading", { level: 1, name: "Billing charges failing" })).toBeVisible();
    expect(screen.getByText("You can read this rule; Editors change it.")).toBeVisible();
    const form = screen.getByRole("form", { name: "Rule" });
    expect(within(form).getByLabelText("Name")).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Save rule" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Delete rule" })).toBeNull();
  });

  it("LogRuleScreen_SavedRuleDeleted_AsksFirstThenGoesToTheAlerts", async () => {
    vi.mocked(api.deleteLogRule).mockResolvedValue(undefined as never);
    renderAt(`/alerts/log-rules/${saved.id}`);

    fireEvent.click(await screen.findByRole("button", { name: "Delete rule" }));
    expect(screen.getByText(/Delete Billing charges failing\? Its open alert resolves\./)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));

    await waitFor(() => expect(api.deleteLogRule).toHaveBeenCalledWith(saved.id));
    await waitFor(() => expect(screen.getByTestId("address")).toHaveTextContent("/alerts"));
  });
});
