import type {
  Agent,
  AgentState,
  MonitoredServer,
  SqlServerEncryption,
  SqlServerPlatform,
  SqlServerState,
} from "../api/types";
import { formatBytes } from "../home/homeFormat";

/** The colour a state is shown in: fine, needs someone, or not yet known. */
export type Tone = "ok" | "bad" | "wait";

/** The database engines Veyra's agents read (ADR 0019, VEY-33). */
export type ServerEngine = "SqlServer" | "PostgreSQL";

/** A state as the page says it. */
export interface StateWords {
  /** The short label on the state's chip. */
  label: string;
  /** Its colour. */
  tone: Tone;
}

/** One line of the check that follows saving a server. */
export interface CheckLine {
  /** What is checked, such as "Reached sql-prod-01:1433". */
  text: string;
  /** Whether it worked: true, false, or null while unknown. */
  passed: boolean | null;
  /** A note after it, such as what to do about a failure. */
  note?: string;
}

const serverWords: Record<SqlServerState, StateWords> = {
  AgentNotConnected: { label: "Agent not connected", tone: "wait" },
  AgentOffline: { label: "Agent offline", tone: "bad" },
  ConfigurationFailed: { label: "Agent refused its settings", tone: "bad" },
  LoginFailed: { label: "Login failed", tone: "bad" },
  Unreachable: { label: "Not reachable", tone: "bad" },
  CertificateRejected: { label: "Certificate refused", tone: "bad" },
  GrantMissing: { label: "A grant is missing", tone: "bad" },
  Failing: { label: "Reading fails", tone: "bad" },
  Receiving: { label: "Receiving", tone: "ok" },
  WaitingForData: { label: "Waiting for first data", tone: "wait" },
};

const agentWords: Record<AgentState, StateWords> = {
  NotConnected: { label: "Not connected yet", tone: "wait" },
  Offline: { label: "Offline", tone: "bad" },
  ConfigurationFailed: { label: "Refused its settings", tone: "bad" },
  Unhealthy: { label: "Unhealthy", tone: "bad" },
  Online: { label: "Online", tone: "ok" },
};

/** The names of the three kinds of SQL Server, as the page offers them. */
export const platformLabels: Record<SqlServerPlatform, string> = {
  SqlServer: "SQL Server",
  ManagedInstance: "Azure SQL Managed Instance",
  AzureSqlDatabase: "Azure SQL Database",
};

/** The names of the three ways to encrypt, as the page offers them. */
export const encryptionLabels: Record<SqlServerEncryption, string> = {
  Required: "Required",
  TrustServerCertificate: "Trust its certificate",
  Off: "Off",
};

/**
 * A server's state in words.
 *
 * @param state - The state.
 * @returns Its label and colour.
 */
export function serverStateWords(state: SqlServerState): StateWords {
  return serverWords[state];
}

/**
 * An agent's state in words.
 *
 * @param state - The state.
 * @returns Its label and colour.
 */
export function agentStateWords(state: AgentState): StateWords {
  return agentWords[state];
}

/**
 * The words for the agent that reads a server, as a sentence names it.
 *
 * @param server - The server.
 * @param agents - Every agent, to tell the built-in one.
 * @returns "the built-in agent", or "the agent" and its name.
 */
export function readerOf(server: MonitoredServer, agents: Agent[]): string {
  const agent = agents.find((one) => one.id === server.agentId);

  return agent?.placement === "BuiltIn" ? "the built-in agent" : `the agent ${server.agentName}`;
}

/** The words with a capital first letter, to start a sentence. */
function capital(words: string): string {
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * How long ago something happened, in a few words.
 *
 * @param iso - When, in ISO 8601; null for never.
 * @param now - The current time.
 * @returns Such as "8 s ago", "3 min ago", or "2 h ago"; "never" for null.
 */
export function ago(iso: string | null, now: Date): string {
  if (!iso) {
    return "never";
  }

  const seconds = Math.max(0, Math.round((now.getTime() - new Date(iso).getTime()) / 1000));

  if (seconds < 60) {
    return `${seconds} s ago`;
  }

  if (seconds < 3600) {
    return `${Math.floor(seconds / 60)} min ago`;
  }

  if (seconds < 86_400) {
    return `${Math.floor(seconds / 3600)} h ago`;
  }

  return `${Math.floor(seconds / 86_400)} d ago`;
}

/**
 * What a server's state means and what to do about it, in a sentence or two.
 *
 * @param server - The server with its state.
 * @param now - The current time.
 * @param reader - The words for the agent that reads it, from {@link readerOf}.
 * @param engine - What the server runs; PostgreSQL names its role, pg_monitor, and pg_hba.conf instead of a login.
 * @returns The sentence.
 */
export function serverExplanation(
  server: MonitoredServer,
  now: Date,
  reader = `the agent ${server.agentName}`,
  engine: ServerEngine = "SqlServer",
): string {
  const postgres = engine === "PostgreSQL";

  switch (server.state) {
    case "AgentNotConnected":
      return `${capital(reader)} has not connected yet. In Veyra's Docker Compose deployment it starts beside Veyra by itself.`;
    case "AgentOffline":
      return `${capital(reader)} last reported ${ago(server.since, now)}. Check that its container or service runs.`;
    case "ConfigurationFailed":
      return `The agent refused the settings Veyra sent and keeps its last ones: ${server.detail ?? "no reason given"}.`;
    case "LoginFailed":
      return postgres
        ? `PostgreSQL refused the role ${server.login}: a wrong password, the role was never created, or pg_hba.conf does not let the agent in. Enter the password again, or run the script again.`
        : `SQL Server refused the login ${server.login}: a wrong password, or the login was never created. Enter the password again, or run the login script again.`;
    case "Unreachable":
      return `The agent cannot reach ${server.address}:${server.port}. Check the address and the port, and that a firewall lets the agent through.`;
    case "CertificateRejected":
      return postgres
        ? "The encrypted connection failed: the agent does not trust the server's certificate, or the server does not take TLS. Choose “Trust its certificate”, turn encryption off, or give the server a certificate the agent trusts."
        : "The agent does not trust the server's certificate. Choose “Trust its certificate”, or give the server a certificate the agent trusts.";
    case "GrantMissing":
      return postgres
        ? "The role signs in, but is not a member of pg_monitor, so some figures are missing. Run the script again."
        : "The login works, but a grant is missing, so some figures are missing. Run the login script again.";
    case "Failing":
      return `Reading fails: ${server.detail ?? "no reason given"}.`;
    case "Receiving":
      return `Last figures ${ago(server.since, now)}.`;
    case "WaitingForData":
      return `Saved ${ago(server.changedAt, now)}. The agent picks it up within half a minute; the first figures follow.`;
  }
}

/**
 * The check after saving a server, line by line, as far as its state tells.
 *
 * @param server - The server with its state.
 * @param reader - The words for the agent that reads it, from {@link readerOf}.
 * @param engine - What the server runs, for the words of a failed login.
 * @returns The lines, in the order a connection gets that far.
 */
export function checkLines(
  server: MonitoredServer,
  reader = `the agent ${server.agentName}`,
  engine: ServerEngine = "SqlServer",
): CheckLine[] {
  const agentFails = ["AgentNotConnected", "AgentOffline", "ConfigurationFailed"].includes(server.state);
  const steps: SqlServerState[] = ["Unreachable", "CertificateRejected", "LoginFailed", "GrantMissing"];
  const failedAt = server.state === "Failing" ? steps.length - 1 : steps.indexOf(server.state);
  const known = server.state === "Receiving" || failedAt >= 0;

  const line = (index: number, text: string, note?: string): CheckLine => ({
    text,
    passed: !known ? null : failedAt < 0 || index < failedAt ? true : index === failedAt ? false : null,
    note: known && index === failedAt ? note : undefined,
  });

  return [
    {
      text: `${capital(reader)} has the settings`,
      passed: agentFails ? false : server.state === "WaitingForData" ? null : true,
      note: agentFails ? serverStateWords(server.state).label : undefined,
    },
    line(0, `Reached ${server.address}:${server.port}`, "check the address, the port, and the firewall"),
    line(
      1,
      server.encryption === "Off" ? "Connected without encryption" : "Encrypted connection",
      "the certificate is not trusted",
    ),
    line(
      2,
      `Logged in as ${server.login}`,
      engine === "PostgreSQL"
        ? "wrong password, no such role, or pg_hba.conf turns the agent away"
        : "wrong password, or the login does not exist",
    ),
    line(
      3,
      "Read every figure",
      server.state === "Failing" ? (server.detail ?? undefined) : "run the login script again: a grant is missing",
    ),
  ];
}

// No letters that are easy to mix up when read aloud, and nothing SQL or a URL treats specially.
const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";

/**
 * A strong password for the login, made with the browser's cryptographic generator. It has capitals, small letters,
 * and digits, so it meets SQL Server's password policy.
 *
 * @param random - Fills an array with random bytes; the browser's generator unless a test passes its own.
 * @returns 24 characters.
 */
export function newPassword(
  random: (bytes: Uint8Array<ArrayBuffer>) => Uint8Array<ArrayBuffer> = (bytes) => crypto.getRandomValues(bytes),
): string {
  // Bytes at or above the largest multiple of the alphabet's length are dropped, so every character is equally likely.
  const limit = 256 - (256 % alphabet.length);

  for (;;) {
    let password = "";

    while (password.length < 24) {
      for (const byte of random(new Uint8Array(32))) {
        if (byte < limit && password.length < 24) {
          password += alphabet[byte % alphabet.length];
        }
      }
    }

    if (/[A-Z]/.test(password) && /[a-z]/.test(password) && /[0-9]/.test(password)) {
      return password;
    }
  }
}

/** The systems Veyra's installers put an agent on. */
export type InstallPlatform = "Windows" | "Linux";

/**
 * The one line that installs an agent in another network, to run on a machine there: in PowerShell as an
 * administrator on Windows, as root on Linux.
 *
 * @param platform - The machine's system.
 * @param origin - Veyra's address as that machine reaches it, such as `https://veyra.example.com`.
 * @param code - The agent's one-time code.
 * @returns The command.
 */
export function installCommand(platform: InstallPlatform, origin: string, code: string): string {
  return platform === "Windows"
    ? `irm ${origin}/v1/agents/install.ps1 | iex; Install-VeyraAgent -Code ${code}`
    : `curl -fsSL ${origin}/v1/agents/install.sh | sudo sh -s -- --code ${code}`;
}

/**
 * The one line that updates an installed agent to the version this Veyra expects (VEY-127). It needs no code: its key,
 * settings, and database servers stay, and its previous programs come back if the new ones do not keep running.
 *
 * @param platform - The machine's system.
 * @param origin - Veyra's address as that machine reaches it.
 * @returns The command.
 */
export function updateCommand(platform: InstallPlatform, origin: string): string {
  return platform === "Windows"
    ? `irm ${origin}/v1/agents/install.ps1 | iex; Update-VeyraAgent`
    : `curl -fsSL ${origin}/v1/agents/install.sh | sudo sh -s -- --update`;
}

/**
 * The one line that removes an agent from its machine again.
 *
 * @param platform - The machine's system.
 * @param origin - Veyra's address as that machine reaches it.
 * @returns The command.
 */
export function uninstallCommand(platform: InstallPlatform, origin: string): string {
  return platform === "Windows"
    ? `irm ${origin}/v1/agents/install.ps1 | iex; Uninstall-VeyraAgent`
    : `curl -fsSL ${origin}/v1/agents/install.sh | sudo sh -s -- --uninstall`;
}

/**
 * What an agent's Collector costs on its machine, in words (VEY-135, ADR 0077). CPU is a share of one core, as a
 * process's own counter on the machine counts it.
 *
 * @param cpuCores - The cores it used over its last minute, or null when not measured yet.
 * @param memoryBytes - Its resident memory in bytes, or null.
 * @returns For example `Uses 10% of one CPU core and 120 MB of memory`, or null without figures.
 */
export function agentUsage(cpuCores: number | null, memoryBytes: number | null): string | null {
  const parts: string[] = [];

  if (cpuCores !== null) {
    const percent = Math.round(cpuCores * 100);
    parts.push(`${percent < 1 ? "under 1%" : `${percent}%`} of one CPU core`);
  }

  if (memoryBytes !== null) {
    parts.push(`${formatBytes(memoryBytes)} of memory`);
  }

  return parts.length === 0 ? null : `Uses ${parts.join(" and ")}`;
}
