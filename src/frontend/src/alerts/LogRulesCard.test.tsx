import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../api/client";
import { api } from "../api/client";
import type { Role } from "../api/types";
import { SessionContext, type SessionValue } from "../session/SessionContext";
import { LogRulesCard } from "./LogRulesCard";
import { logRuleName } from "./logRules";
import { billingRule, importerRule } from "./testLogRules";

vi.mock("../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return { ...original, api: { logRules: vi.fn() } };
});

const billing = billingRule;
const heartbeat = importerRule;

/** A session signed in with a role. */
function signedIn(role: Role): SessionValue {
  return {
    state: {
      status: "signedIn",
      session: { id: "1", email: "a@example.com", displayName: "Ana", role, timeZone: "UTC", look: null },
    },
  } as unknown as SessionValue;
}

function renderAs(role: Role) {
  return render(
    <SessionContext value={signedIn(role)}>
      <MemoryRouter>
        <LogRulesCard className="cn-card" />
      </MemoryRouter>
    </SessionContext>,
  );
}

beforeEach(() => {
  vi.mocked(api.logRules).mockResolvedValue({ rules: [billing, heartbeat], limit: 200 });
});

describe("LogRulesCard", () => {
  it("LogRulesCard_Rules_ListsEachWithItsConditionAndStateAndOpensIt", async () => {
    renderAs("Editor");

    const card = await screen.findByRole("region", { name: "Your rules" });
    expect(card).toHaveClass("advanced-only");
    expect(await within(card).findByText("2 of 200")).toBeVisible();

    const rows = within(card).getAllByRole("row").slice(1);
    expect(rows[0]).toHaveTextContent("Billing charges failing");
    expect(rows[0]).toHaveTextContent("more than 5 lines in 5 min");
    expect(rows[0]).toHaveTextContent("critical open");
    expect(rows[1]).toHaveTextContent("query broken");
    expect(rows[1]).toHaveTextContent("fewer than 1 line in 60 min");
    expect(rows[1]).toHaveTextContent("not checked");
    expect(within(card).getAllByRole("link", { name: /Billing charges failing/ })[0]).toHaveAttribute(
      "href",
      `/alerts/log-rules/${billing.id}`,
    );
    expect(within(card).getByRole("link", { name: "New rule" })).toHaveAttribute("href", "/alerts/log-rules/new");
    // Reading the list words the rules' alerts everywhere.
    expect(logRuleName(billing.rule)).toBe("Billing charges failing");
  });

  it("LogRulesCard_Viewer_OffersNoNewRule", async () => {
    renderAs("Viewer");

    await screen.findByText("2 of 200");
    expect(screen.queryByRole("link", { name: "New rule" })).toBeNull();
  });
});
