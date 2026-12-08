import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../api/client";
import { api, ApiError } from "../api/client";
import type { Session } from "../api/types";
import { SignedIn } from "../test/signedIn";
import { forgetDisplayNames, useDisplayNames } from "./useDisplayNames";

vi.mock("../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return {
    ...original,
    api: {
      displayNames: vi.fn(),
      setDisplayName: vi.fn(),
    },
  };
});

const admin: Session = {
  id: "1",
  email: "dana@example.com",
  displayName: "Dana Kim",
  role: "Admin",
  timeZone: "UTC",
  look: { chosen: "console", default: "forecast", mayChoose: true },
};

/** Shows one thing's display name and renames it on a click, as a header does. */
function Probe({ to }: { to: string | null }) {
  const names = useDisplayNames();

  return (
    <>
      <output aria-label="Name">{names.nameOf("database", "microsoft.sql_server sql-prod-01") ?? "none"}</output>
      <button
        type="button"
        onClick={() => void names.setName("database", "microsoft.sql_server sql-prod-01", to).catch(() => undefined)}
      >
        Rename
      </button>
    </>
  );
}

beforeEach(() => {
  forgetDisplayNames();
  vi.mocked(api.displayNames).mockResolvedValue({
    items: [{ kind: "database", name: "microsoft.sql_server sql-prod-01", displayName: "Orders database" }],
  });
});

describe("useDisplayNames", () => {
  it("useDisplayNames_ManyReaders_ReadTheNamesOnce", async () => {
    render(
      <SignedIn session={admin}>
        <Probe to={null} />
        <Probe to={null} />
      </SignedIn>,
    );

    await waitFor(() => expect(screen.getAllByLabelText("Name")[0]).toHaveTextContent("Orders database"));
    expect(api.displayNames).toHaveBeenCalledTimes(1);
  });

  it("useDisplayNames_NoSession_ReadsNothing", () => {
    render(<Probe to={null} />);

    expect(screen.getByLabelText("Name")).toHaveTextContent("none");
    expect(api.displayNames).not.toHaveBeenCalled();
  });

  it("useDisplayNames_Rename_ShowsTheNewNameAtOnce", async () => {
    const user = userEvent.setup();
    vi.mocked(api.setDisplayName).mockResolvedValue({
      kind: "database",
      name: "microsoft.sql_server sql-prod-01",
      displayName: "Orders",
    });
    render(
      <SignedIn session={admin}>
        <Probe to="Orders" />
      </SignedIn>,
    );
    await waitFor(() => expect(screen.getByLabelText("Name")).toHaveTextContent("Orders database"));

    await user.click(screen.getByRole("button", { name: "Rename" }));

    expect(screen.getByLabelText("Name")).toHaveTextContent(/^Orders$/);
    expect(api.setDisplayName).toHaveBeenCalledWith("database", "microsoft.sql_server sql-prod-01", "Orders");
  });

  it("useDisplayNames_Cleared_FallsBackToNone", async () => {
    const user = userEvent.setup();
    vi.mocked(api.setDisplayName).mockResolvedValue(undefined);
    render(
      <SignedIn session={admin}>
        <Probe to={null} />
      </SignedIn>,
    );
    await waitFor(() => expect(screen.getByLabelText("Name")).toHaveTextContent("Orders database"));

    await user.click(screen.getByRole("button", { name: "Rename" }));

    expect(screen.getByLabelText("Name")).toHaveTextContent("none");
  });

  it("useDisplayNames_Refused_TakesTheChangeBack", async () => {
    const user = userEvent.setup();
    vi.mocked(api.setDisplayName).mockRejectedValue(new ApiError(403, "Forbidden"));
    render(
      <SignedIn session={admin}>
        <Probe to="Mine" />
      </SignedIn>,
    );
    await waitFor(() => expect(screen.getByLabelText("Name")).toHaveTextContent("Orders database"));

    await user.click(screen.getByRole("button", { name: "Rename" }));

    await waitFor(() => expect(screen.getByLabelText("Name")).toHaveTextContent("Orders database"));
  });
});
