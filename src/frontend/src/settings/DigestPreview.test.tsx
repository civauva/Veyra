import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../api/client";
import { api, ApiError } from "../api/client";
import { DigestPreview } from "./DigestPreview";

vi.mock("../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return { ...original, api: { digestPreview: vi.fn() } };
});

function renderPanel() {
  return render(
    <MemoryRouter>
      <DigestPreview />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.mocked(api.digestPreview).mockReset();
});

describe("DigestPreview", () => {
  it("builds the preview only when asked, then shows its subject, channels, and text", async () => {
    const user = userEvent.setup();
    vi.mocked(api.digestPreview).mockResolvedValue({
      from: "2026-11-23T08:00:00Z",
      to: "2026-11-30T08:00:00Z",
      subject: "[Veyra] Weekly digest, 23 Nov to 30 Nov 2026: 3 alerts raised",
      body: "Veyra's week from Mon 23 Nov 08:00 to Mon 30 Nov 08:00 (UTC).\n\nAlerts\nproduction: 3 alerts raised.\n",
      channels: ["Team", "Leads"],
    });
    renderPanel();

    expect(api.digestPreview).not.toHaveBeenCalled();
    expect(screen.getByRole("link", { name: "Notifications" })).toHaveAttribute("href", "/notifications");
    await user.click(screen.getByRole("button", { name: "Show the preview" }));

    expect(await screen.findByText("[Veyra] Weekly digest, 23 Nov to 30 Nov 2026: 3 alerts raised")).toBeVisible();
    expect(screen.getByText("Goes to Team, Leads.")).toBeVisible();
    expect(screen.getByLabelText("The digest's text")).toHaveTextContent("production: 3 alerts raised.");
    expect(screen.getByRole("button", { name: "Build it again" })).toBeEnabled();
  });

  it("says what the digest tells, part by part (VEY-123)", () => {
    renderPanel();

    expect(screen.getByText(/alerts, new issues, speed, job runs, hosts and databases, and its own use/)).toBeVisible();
  });

  it("says when no channel receives it", async () => {
    const user = userEvent.setup();
    vi.mocked(api.digestPreview).mockResolvedValue({
      from: "2026-11-23T08:00:00Z",
      to: "2026-11-30T08:00:00Z",
      subject: "[Veyra] Weekly digest, 23 Nov to 30 Nov 2026: a quiet week",
      body: "Veyra's week.\n",
      channels: [],
    });
    renderPanel();

    await user.click(screen.getByRole("button", { name: "Show the preview" }));

    expect(await screen.findByText("No email channel receives it yet, so nothing goes out.")).toBeVisible();
  });

  it("shows why the preview failed", async () => {
    const user = userEvent.setup();
    vi.mocked(api.digestPreview).mockRejectedValue(new ApiError(500, "The database is not reachable."));
    renderPanel();

    await user.click(screen.getByRole("button", { name: "Show the preview" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("The database is not reachable.");
  });

  it("explains itself with a question mark", async () => {
    const user = userEvent.setup();
    renderPanel();

    await user.click(screen.getByRole("button", { name: "What Weekly digest preview means" }));

    expect(screen.getByRole("tooltip")).toHaveTextContent(/Nothing is sent/);
  });
});
