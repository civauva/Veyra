import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../api/client";
import { api } from "../api/client";
import type { LogIndexedProperties, LogIndexedProperty } from "../api/types";
import { SignedIn } from "../test/signedIn";
import { sessionWith, settingsViewerAccess } from "../users/testAccess";
import { LogProperties, formatBytes } from "./LogProperties";

vi.mock("../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return {
    ...original,
    api: {
      logProperties: vi.fn(),
      pinLogProperty: vi.fn(),
      unpinLogProperty: vi.fn(),
      forbidLogProperty: vi.fn(),
      allowLogProperty: vi.fn(),
    },
  };
});

const elapsed: LogIndexedProperty = {
  name: "Elapsed",
  kind: "Number",
  pinned: false,
  reason: "Searched on 5 of the last 7 days, in 412 queries.",
  addedAt: "2026-12-06T09:00:00Z",
  addedBy: "Veyra",
  daysIndexed: 3,
  days: 9,
  bytes: 12_400_000,
  daysUsed: 5,
  queries: 412,
};

const tenant: LogIndexedProperty = {
  ...elapsed,
  name: "Tenant",
  kind: "Text",
  pinned: true,
  reason: null,
  addedBy: "ada@example.com",
  daysIndexed: 9,
};

const choice: LogIndexedProperties = {
  items: [tenant, elapsed],
  candidates: [
    {
      name: "CustomerId",
      kind: "Text",
      daysUsed: 1,
      queries: 2,
      mostRefusals: 0,
      checkedRecords: 90_000,
      qualifies: false,
    },
  ],
  forbidden: [{ name: "user.email", at: "2026-12-04T10:00:00Z", by: "ada@example.com" }],
  budget: 5,
  most: 10,
};

function show() {
  render(
    <MemoryRouter>
      <LogProperties />
    </MemoryRouter>,
  );
}

describe("LogProperties", () => {
  beforeEach(() => {
    vi.mocked(api.logProperties).mockResolvedValue(choice);
    vi.mocked(api.pinLogProperty).mockResolvedValue(elapsed);
    vi.mocked(api.unpinLogProperty).mockResolvedValue(undefined);
    vi.mocked(api.forbidLogProperty).mockResolvedValue(undefined);
    vi.mocked(api.allowLogProperty).mockResolvedValue(undefined);
  });

  it("shows each property with how it was chosen and why, how far its index is built, and its room", async () => {
    show();

    const card = await screen.findByRole("article", { name: "Elapsed" });
    expect(card).toHaveTextContent("Automatic");
    expect(card).toHaveTextContent("Building: 3 of 9 days indexed, newest first");
    expect(card).toHaveTextContent("12 MB on disk");
    expect(card).toHaveTextContent("Searched on 5 of the last 7 days, in 412 queries.");
    expect(screen.getByRole("article", { name: "Tenant" })).toHaveTextContent("Pinned by ada@example.com");
    expect(screen.getByText("2 of 5")).toBeInTheDocument();
  });

  it("lists what waits and what is forbidden, as Advanced parts", async () => {
    show();

    const waiting = await screen.findByRole("region", { name: "Next in line" });
    expect(within(waiting).getByText("CustomerId")).toBeInTheDocument();
    expect(waiting).toHaveTextContent("1 of 7 days · 2 queries · qualifies on 2 days");
    expect(waiting).toHaveClass("advanced-only");
    expect(screen.getByRole("region", { name: "Forbidden" })).toHaveTextContent("user.email");
  });

  it("pins a property chosen automatically from its card", async () => {
    const user = userEvent.setup();
    show();

    const card = await screen.findByRole("article", { name: "Elapsed" });
    await user.click(within(card).getByRole("button", { name: "Pin" }));

    expect(api.pinLogProperty).toHaveBeenCalledWith("Elapsed", "Number");
  });

  it("pins a property by name as a number", async () => {
    const user = userEvent.setup();
    show();

    await user.type(await screen.findByRole("textbox", { name: /^Property/ }), "Duration");
    await user.selectOptions(screen.getByRole("combobox", { name: /^Indexed as/ }), "Number");
    await user.click(screen.getByRole("button", { name: "Pin it" }));

    expect(api.pinLogProperty).toHaveBeenCalledWith("Duration", "Number");
  });

  it("asks before it forbids a property, and allows a forbidden one", async () => {
    const user = userEvent.setup();
    show();

    const card = await screen.findByRole("article", { name: "Tenant" });
    await user.click(within(card).getByRole("button", { name: "Forbid" }));
    await user.click(within(card).getByRole("button", { name: "Stop and forbid Tenant" }));
    await user.click(
      within(screen.getByRole("region", { name: "Forbidden" })).getByRole("button", { name: "Allow user.email" }),
    );

    expect(api.forbidLogProperty).toHaveBeenCalledWith("Tenant");
    expect(api.allowLogProperty).toHaveBeenCalledWith("user.email");
  });

  it("unpins a pinned property after asking", async () => {
    const user = userEvent.setup();
    show();

    const card = await screen.findByRole("article", { name: "Tenant" });
    await user.click(within(card).getByRole("button", { name: "Unpin" }));
    await user.click(within(card).getByRole("button", { name: "Unpin Tenant" }));

    expect(api.unpinLogProperty).toHaveBeenCalledWith("Tenant");
  });

  it("says when automatic indexing is off", async () => {
    vi.mocked(api.logProperties).mockResolvedValue({ ...choice, items: [], budget: 0 });
    show();

    expect(await screen.findByText(/Automatic indexing is off/)).toBeInTheDocument();
  });

  it("offers no change to someone who only reads Settings", async () => {
    render(
      <SignedIn session={sessionWith("Editor", settingsViewerAccess)}>
        <MemoryRouter>
          <LogProperties />
        </MemoryRouter>
      </SignedIn>,
    );

    const card = await screen.findByRole("article", { name: "Elapsed" });
    expect(within(card).queryByRole("button")).toBeNull();
    expect(screen.queryByRole("button", { name: "Pin it" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Allow/ })).toBeNull();
  });

  it("writes sizes in the largest unit", () => {
    expect(formatBytes(512)).toBe("512 bytes");
    expect(formatBytes(1_500)).toBe("1.5 kB");
    expect(formatBytes(2_400_000_000)).toBe("2.4 GB");
  });
});
