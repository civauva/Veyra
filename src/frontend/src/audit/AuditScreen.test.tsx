import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../api/client";
import { api } from "../api/client";
import type { AuditPage, AuditRecord } from "../api/types";
import { useIsAdmin } from "../session/useIsAdmin";
import { AuditScreen } from "./AuditScreen";

vi.mock("../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return {
    ...original,
    api: {
      auditRecords: vi.fn(),
      auditRecord: vi.fn(),
      auditExportUrl: original.api.auditExportUrl,
      checkAudit: vi.fn(),
    },
  };
});

vi.mock("../session/useIsAdmin", () => ({ useIsAdmin: vi.fn(() => false) }));

const granted: AuditRecord = {
  sequence: 7,
  chainedAt: "2026-11-30T07:52:01Z",
  time: "2026-11-30T07:52:00Z",
  service: "vpower",
  environment: "production",
  action: "audit.role.granted",
  actor: "ana.k",
  target: "user marko.p",
  outcome: "success",
  body: "Gave marko.p the Admin role",
  traceId: "4bf92f3577b34da6a3ce929d0e0e4736",
  spanId: "00f067aa0ba902b7",
  attributes: {},
  resourceAttributes: {},
  previousHash: "a".repeat(64),
  hash: "b".repeat(64),
};

const page: AuditPage = {
  records: [granted, { ...granted, sequence: 6, action: "veyra.audit.read", service: "veyra", actor: "admin" }],
  next: 6,
  check: {
    at: "2026-11-30T03:00:00Z",
    records: 41208,
    intact: true,
    firstBad: null,
    lastSequence: 41208,
    lastHash: "c".repeat(64),
  },
};

function show() {
  render(
    <MemoryRouter>
      <AuditScreen />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.mocked(api.auditRecords).mockResolvedValue(page);
  vi.mocked(api.auditRecord).mockResolvedValue({
    ...granted,
    attributes: { "event.name": "audit.role.granted", role: "Admin" },
  });
  vi.mocked(useIsAdmin).mockReturnValue(false);
});

describe("AuditScreen", () => {
  it("lists the records with the chain's state, Veyra's own reads named as Veyra", async () => {
    show();

    const row = await screen.findByRole("row", { name: /ana\.k/ });
    expect(within(row).getByText("audit.role.granted")).toBeInTheDocument();
    expect(within(row).getByText("user marko.p")).toBeInTheDocument();
    expect(screen.getByRole("row", { name: /veyra\.audit\.read/ })).toHaveTextContent("Veyra");
    expect(screen.getByRole("region", { name: "Chain" })).toHaveTextContent("Chain intact");
    // The chain is a badge by the title; how many records and when they were checked is the Records card's line.
    expect(screen.getByRole("region", { name: "Chain" }).closest("h1")).not.toBeNull();
    expect(screen.getByRole("region", { name: "Records" })).toHaveTextContent(/41,208 records · checked /);
    expect(screen.queryByRole("button", { name: "Check now" })).not.toBeInTheDocument();
  });

  it("puts the filters and the records in one card under the common head (VEY-241)", async () => {
    show();

    const records = await screen.findByRole("region", { name: "Records" });
    expect(within(records).getByRole("form", { name: "Filters" })).toBeVisible();
    expect(within(records).getByRole("row", { name: /ana\.k/ })).toBeVisible();
    expect(screen.getByRole("heading", { level: 1, name: /Audit trail/ }).closest("header")).toHaveClass("screen-head");
  });

  it("calls the sender a service, as everywhere else in Veyra (ADR 0051)", async () => {
    show();
    await screen.findByRole("row", { name: /ana\.k/ });

    expect(screen.getByRole("columnheader", { name: "Service" })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Service" })).toBeInTheDocument();
    expect(screen.queryByText(/Application/)).not.toBeInTheDocument();
  });

  it("filters on the server, and exports what the filter shows", async () => {
    const user = userEvent.setup();
    show();
    await screen.findByRole("row", { name: /ana\.k/ });

    await user.type(screen.getByRole("textbox", { name: "Action" }), "audit.role.*");
    await user.click(screen.getByRole("button", { name: "Apply" }));

    await waitFor(() => {
      const [params] = vi.mocked(api.auditRecords).mock.lastCall ?? [new URLSearchParams()];
      expect(params.get("action")).toBe("audit.role.*");
    });
    await waitFor(() =>
      expect(screen.getByRole("link", { name: "Export CSV" }).getAttribute("href")).toContain("action=audit.role.*"),
    );
  }, 15_000);

  it("opens a record whole, with its attributes, hashes, and trace", async () => {
    const user = userEvent.setup();
    show();
    const row = await screen.findByRole("row", { name: /ana\.k/ });

    await user.click(within(row).getByRole("button"));

    expect(await screen.findByText("Gave marko.p the Admin role")).toBeInTheDocument();
    expect(screen.getByText("role")).toBeInTheDocument();
    expect(screen.getByText("b".repeat(64))).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open its trace" })).toHaveAttribute(
      "href",
      "/traces/4bf92f3577b34da6a3ce929d0e0e4736",
    );
  });

  it("lets an Admin check the chain now", async () => {
    vi.mocked(useIsAdmin).mockReturnValue(true);
    const check = page.check;

    if (!check) {
      throw new Error("The fixture has a chain check.");
    }

    vi.mocked(api.checkAudit).mockResolvedValue({ ...check, intact: false, firstBad: 12 });
    const user = userEvent.setup();
    show();

    await user.click(await screen.findByRole("button", { name: "Check now" }));

    expect(await screen.findByText("Chain broken at record 12")).toBeInTheDocument();
  });

  it("loads older records on request", async () => {
    vi.mocked(api.auditRecords)
      .mockResolvedValueOnce(page)
      .mockResolvedValueOnce({
        ...page,
        records: [{ ...granted, sequence: 3, actor: "ivan.r" }],
        next: null,
      });
    const user = userEvent.setup();
    show();

    await user.click(await screen.findByRole("button", { name: "Load older records" }));

    expect(await screen.findByRole("row", { name: /ivan\.r/ })).toBeInTheDocument();
    const [params] = vi.mocked(api.auditRecords).mock.lastCall ?? [new URLSearchParams()];
    expect(params.get("before")).toBe("6");
    expect(screen.queryByRole("button", { name: "Load older records" })).not.toBeInTheDocument();
  });
});
