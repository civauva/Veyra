import { describe, expect, it } from "vitest";

import type { Agent, SqlServer } from "../../api/types";
import { sameMachine, watchOffer } from "./machineWatch";

const agent: Agent = {
  id: "a1",
  name: "Office",
  placement: "Remote",
  state: "Online",
  version: "0.140.0",
  hostName: "PC-DRAZAN-2023",
  operatingSystem: "windows",
  lastSeenAt: null,
  error: null,
  servers: 1,
  createdAt: "2026-11-01T00:00:00Z",
  installed: true,
  codeExpiresAt: null,
  host: false,
  eventLog: false,
  iis: false,
  docker: false,
  hostEnvironment: "production",
  expectedVersion: "0.140.0",
  versionState: "Current",
  cpuCores: null,
  memoryBytes: null,
};

const server = { name: "sql-office", address: "localhost", agentId: "a1" } as SqlServer;

describe("sameMachine", () => {
  it.each([
    ["localhost", true],
    ["127.0.0.1", true],
    [".", true],
    ["(local)\\SQLEXPRESS", true],
    ["pc-drazan-2023", true],
    ["PC-DRAZAN-2023.corp.example.com,1433", true],
    ["sql-02", false],
    ["10.0.0.4", false],
  ])("tells whether %s is the agent's machine", (address, expected) => {
    expect(sameMachine(address, "PC-DRAZAN-2023")).toBe(expected);
  });
});

describe("watchOffer", () => {
  it("offers the installed agent on the server's machine that does not watch it yet", () => {
    expect(watchOffer("sql-office", [server], [agent])).toEqual({ agent, hostName: "PC-DRAZAN-2023" });
  });

  it("offers nothing for the built-in agent, a watched machine, another machine, or an unknown server", () => {
    expect(watchOffer("sql-office", [server], [{ ...agent, placement: "BuiltIn" }])).toBeNull();
    expect(watchOffer("sql-office", [server], [{ ...agent, host: true }])).toBeNull();
    expect(watchOffer("sql-office", [{ ...server, address: "sql-02" }], [agent])).toBeNull();
    expect(watchOffer("other", [server], [agent])).toBeNull();
  });
});
