import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import type { SilenceDetails } from "../api/types";
import { SilenceSeen } from "./SilenceSeen";

const base: SilenceDetails = {
  lastFiguresAt: "2026-12-15T10:42:00Z",
  cause: "unreachable",
  detail: "dial tcp 10.0.0.5:1433: connection refused",
  agent: "Company network",
  agentLastSeenAt: "2026-12-15T10:46:40Z",
  servers: [],
};

function show(silence: SilenceDetails) {
  render(
    <MemoryRouter>
      <SilenceSeen silence={silence} now={new Date("2026-12-15T10:47:00Z")} />
    </MemoryRouter>,
  );
}

describe("SilenceSeen (VEY-249)", () => {
  it("says the agent cannot reach the server, with its error and when the agent last polled", () => {
    show(base);

    expect(screen.getByText("Cannot reach the server")).toBeInTheDocument();
    expect(screen.getByText("dial tcp 10.0.0.5:1433: connection refused")).toBeInTheDocument();
    expect(screen.getByText(/Company network polled 20 s ago/)).toBeInTheDocument();
    expect(screen.getByText(/Last figures 5 min ago/)).toBeInTheDocument();
  });

  it("names the servers a stopped agent reads, each leading to its page", () => {
    show({
      ...base,
      cause: "agent-stopped",
      detail: null,
      agentLastSeenAt: "2026-12-15T10:38:00Z",
      servers: ["microsoft.sql_server sql01", "postgresql pg-02"],
    });

    expect(screen.getByText("The Veyra agent stopped")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "SQL Server sql01" })).toHaveAttribute(
      "href",
      "/databases/microsoft.sql_server/sql01",
    );
    expect(screen.getByRole("link", { name: "PostgreSQL pg-02" })).toBeInTheDocument();
  });

  it("says nothing more is known when no agent reads it", () => {
    show({ ...base, cause: "no-figures", detail: null, agent: null, agentLastSeenAt: null });

    expect(screen.getByText("No figures arrive")).toBeInTheDocument();
    expect(screen.queryByText(/polled/)).not.toBeInTheDocument();
  });
});
