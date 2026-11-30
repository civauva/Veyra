import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../api/client";
import { api } from "../api/client";
import type { Session } from "../api/types";
import { SignedIn } from "../test/signedIn";
import { adminAccess, sessionWith, settingsViewerAccess } from "../users/testAccess";
import { IntegrationScreen } from "./IntegrationScreen";
import { prodDetails } from "./testIntegrations";

vi.mock("../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return { ...original, api: { sqlServerIntegration: vi.fn() } };
});

function renderAs(session: Session) {
  render(
    <SignedIn session={session}>
      <MemoryRouter initialEntries={[`/integrations/sqlserver/${prodDetails.integration.id}`]}>
        <Routes>
          <Route path="/integrations/sqlserver/:id" element={<IntegrationScreen />} />
        </Routes>
      </MemoryRouter>
    </SignedIn>,
  );
}

beforeEach(() => {
  vi.mocked(api.sqlServerIntegration).mockResolvedValue(prodDetails);
});

describe("IntegrationScreen", () => {
  it("shows the package without Update, Remove, or Validate now to a person who may only read it (ADR 0047)", async () => {
    renderAs(sessionWith("Editor", settingsViewerAccess));

    expect(await screen.findByRole("heading", { level: 2, name: /Package/ })).toBeVisible();
    expect(screen.getByRole("note")).toHaveTextContent("Only Admins change these settings.");
    expect(screen.queryByRole("button", { name: /^Update to/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Remove integration" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Validate now" })).not.toBeInTheDocument();
  });

  it("keeps every action for an Admin", async () => {
    renderAs(sessionWith("Admin", adminAccess));

    expect(await screen.findByRole("button", { name: "Remove integration" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Validate now" })).toBeEnabled();
    expect(screen.queryByRole("note")).not.toBeInTheDocument();
  });
});
