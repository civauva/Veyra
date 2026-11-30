import type { Agent, SqlServer } from "../../api/types";

/** Addresses that mean the machine the agent runs on. */
const local = new Set(["localhost", "127.0.0.1", "::1", ".", "(local)"]);

/**
 * Whether a server's address names the machine an agent runs on: a local address, or the agent's host name with or
 * without its domain, ignoring case. A named instance (`HOST\INSTANCE`) and a port (`HOST,1433`) are left out first.
 *
 * @param address - The address the agent connects to, as set on Settings.
 * @param hostName - The machine the agent runs on, as it reported it.
 * @returns True when they are one machine.
 */
export function sameMachine(address: string, hostName: string | null): boolean {
  const machine = address.trim().split(/[\\,]/)[0]?.toLowerCase() ?? "";

  if (local.has(machine)) {
    return true;
  }

  if (!hostName) {
    return false;
  }

  const short = (name: string) => name.toLowerCase().split(".")[0];
  const host = hostName.toLowerCase();

  return machine === host || short(machine) === short(host);
}

/** What {@link watchOffer} finds: the agent on a SQL Server's machine that does not watch it yet. */
export interface MachineOffer {
  /** The agent that reads the server. */
  agent: Agent;
  /** The machine, as the agent reported it. */
  hostName: string;
}

/**
 * Whether Veyra can offer to watch a SQL Server's machine in one click (VEY-107): an installed agent reads the server
 * from the server's own machine and does not watch that machine yet. The built-in agent runs in a container and
 * cannot watch a host.
 *
 * @param serverName - The server's name in Veyra.
 * @param servers - The SQL Servers, from Settings.
 * @param agents - The agents.
 * @returns The offer, or null.
 */
export function watchOffer(serverName: string, servers: SqlServer[], agents: Agent[]): MachineOffer | null {
  const server = servers.find((one) => one.name === serverName);
  const agent = server ? agents.find((one) => one.id === server.agentId) : undefined;

  if (!server || !agent || agent.placement !== "Remote" || !agent.installed || agent.host || !agent.hostName) {
    return null;
  }

  return sameMachine(server.address, agent.hostName) ? { agent, hostName: agent.hostName } : null;
}
