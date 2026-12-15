import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../../api/client";
import { api, ApiError } from "../../api/client";
import type { Session, SqlServerWatch } from "../../api/types";
import { SignedIn } from "../../test/signedIn";
import { WatchNow } from "./WatchNow";

vi.mock("../../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return {
    ...original,
    api: { sqlServerWatch: vi.fn(), startSqlServerWatch: vi.fn(), stopSqlServerWatch: vi.fn() },
  };
});

const person = (role: Session["role"]): Session => ({
  id: "1",
  email: "ana@example.com",
  displayName: "Ana",
  role,
  timeZone: null,
  look: { chosen: null, default: "console", mayChoose: true },
});

const off: SqlServerWatch = {
  server: "sql-prod-01",
  available: true,
  reason: null,
  watching: false,
  startedAt: null,
  startedBy: null,
  until: null,
  intervalSeconds: 5,
  lengthMinutes: 10,
};

/** A watch that runs for another 8 minutes. */
function on(): SqlServerWatch {
  return {
    ...off,
    watching: true,
    startedAt: new Date(Date.now() - 2 * 60_000).toISOString(),
    startedBy: "Ana",
    until: new Date(Date.now() + 8 * 60_000).toISOString(),
  };
}

function renderSwitch(role: Session["role"] = "Editor", onWatching = vi.fn()) {
  render(
    <SignedIn session={person(role)}>
      <WatchNow server="sql-prod-01" onWatching={onWatching} />
    </SignedIn>,
  );

  return onWatching;
}

beforeEach(() => {
  vi.mocked(api.sqlServerWatch).mockResolvedValue(off);
});

describe("WatchNow", () => {
  it("starts a watch, then offers to keep watching or stop", async () => {
    vi.mocked(api.startSqlServerWatch).mockResolvedValue(on());
    const onWatching = renderSwitch();

    await userEvent.click(await screen.findByRole("button", { name: "Watch now" }));

    expect(api.startSqlServerWatch).toHaveBeenCalledWith("sql-prod-01");
    expect(await screen.findByRole("status")).toHaveTextContent(/Watching · every 5 s · until .* started by Ana/);
    expect(screen.getByRole("button", { name: "Keep watching" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Stop" })).toBeVisible();
    expect(onWatching).toHaveBeenLastCalledWith(true);
  });

  it("stops a running watch at once", async () => {
    vi.mocked(api.sqlServerWatch).mockResolvedValue(on());
    vi.mocked(api.stopSqlServerWatch).mockResolvedValue(off);
    const onWatching = renderSwitch();

    await userEvent.click(await screen.findByRole("button", { name: "Stop" }));

    expect(api.stopSqlServerWatch).toHaveBeenCalledWith("sql-prod-01");
    expect(await screen.findByRole("button", { name: "Watch now" })).toBeVisible();
    expect(onWatching).toHaveBeenLastCalledWith(false);
  });

  it("shows a Viewer a running watch without the buttons", async () => {
    vi.mocked(api.sqlServerWatch).mockResolvedValue(on());
    renderSwitch("Viewer");

    expect(await screen.findByRole("status")).toHaveTextContent("Watching");
    expect(screen.queryByRole("button", { name: /^(Watch now|Keep watching|Stop)$/ })).not.toBeInTheDocument();
  });

  it("shows nothing to a Viewer while nobody watches", async () => {
    renderSwitch("Viewer");

    await vi.waitFor(() => expect(api.sqlServerWatch).toHaveBeenCalled());
    expect(screen.queryByRole("group", { name: "Watch now" })).not.toBeInTheDocument();
  });

  it("shows nothing for a server no Veyra agent reads", async () => {
    vi.mocked(api.sqlServerWatch).mockRejectedValue(new ApiError(404, "Not found"));
    renderSwitch();

    await vi.waitFor(() => expect(api.sqlServerWatch).toHaveBeenCalled());
    expect(screen.queryByRole("group", { name: "Watch now" })).not.toBeInTheDocument();
  });

  it("does not count a watch whose end has passed", async () => {
    vi.mocked(api.sqlServerWatch).mockResolvedValue({ ...on(), until: new Date(Date.now() - 1000).toISOString() });
    const onWatching = renderSwitch();

    expect(await screen.findByRole("button", { name: "Watch now" })).toBeVisible();
    expect(onWatching).toHaveBeenLastCalledWith(false);
  });

  it("says why a start was refused", async () => {
    vi.mocked(api.startSqlServerWatch).mockRejectedValue(
      new ApiError(400, "sql-prod-01 does not read Activity and blocking."),
    );
    renderSwitch();

    await userEvent.click(await screen.findByRole("button", { name: "Watch now" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("does not read Activity and blocking");
  });
});
