import { Fragment, useCallback, useEffect, useState } from "react";

import { api } from "../api/client";
import type { Agent } from "../api/types";
import { HelpTip } from "../ui/HelpTip";
import { HostIcon } from "../metrics/MetricCards";
import { ReadOnlyFieldset } from "../session/ReadOnlyFieldset";
import { useAdminOnly } from "../session/useAdminOnly";
import { AddAgentCard } from "./AddAgentCard";
import { BuiltInAgentGuide } from "./BuiltInAgentGuide";
import { CommandBlock } from "../ui/CommandBlock";
import { ShowInAdvanced, useViewMode } from "../ui/ViewToggle";
import { HostWatchForm } from "./HostWatchForm";
import { InstallBox } from "./InstallBox";
import {
  agentStateWords,
  agentUsage,
  ago,
  uninstallCommand,
  updateCommand,
  type InstallPlatform,
  type StateWords,
} from "./monitoringFormat";
import { StateChip } from "./StateChip";
import "./monitoring.css";

/** How often the list asks again, so a newly started agent shows without a reload. */
const refreshEvery = 10_000;

/** How often it asks while an install box waits for its agent. */
const waitingEvery = 3_000;

/** The message of anything thrown. */
function messageOf(failure: unknown): string {
  return failure instanceof Error ? failure.message : String(failure);
}

/** An install box that is open: which agent, and its code. */
interface OpenInstall {
  /** The agent's ID. */
  agentId: string;
  /** Its name. */
  agentName: string;
  /** Its one-time code. */
  code: string;
  /** When the code stops working, in ISO 8601. */
  expiresAt: string;
}

/**
 * The line under an agent's name: where it runs, what it reads, and its version.
 *
 * @param agent - The agent.
 * @param now - The current time.
 * @returns The line.
 */
function agentLine(agent: Agent, now: Date): string {
  const place = agent.placement === "BuiltIn" ? "Beside Veyra" : "In another network";
  const parts = [
    agent.hostName ? `${place} on ${agent.hostName}` : place,
    agent.servers === 1 ? "reads 1 database server" : `reads ${agent.servers} database servers`,
  ];

  if (agent.version) {
    parts.push(`version ${agent.version}`);
  }

  if (agent.operatingSystem) {
    parts.push(agent.operatingSystem);
  }

  parts.push(agent.lastSeenAt ? `last seen ${ago(agent.lastSeenAt, now)}` : "never connected");

  return parts.join(" · ");
}

/**
 * An agent's state in words; an agent in another network that was never installed says so.
 *
 * @param agent - The agent.
 * @returns Its label and colour.
 */
function wordsOf(agent: Agent): StateWords {
  return agent.installed ? agentStateWords(agent.state) : { label: "Not installed yet", tone: "wait" };
}

/**
 * Whether an agent needs someone: it is not installed, does not run as it should, or runs another version than Veyra
 * expects. Simple shows only these (VEY-242).
 *
 * @param agent - The agent.
 * @returns True when it needs you.
 */
function needsYou(agent: Agent): boolean {
  return wordsOf(agent).tone !== "ok" || agent.versionState !== "Current";
}

/** What each state of an installed agent means, behind the question mark beside its chip (VEY-60). */
const stateMeanings: Record<Agent["state"], string> = {
  Online:
    "It polls Veyra every 30 seconds and runs the settings Veyra sent it, so a change " +
    "made here reaches it within that time.",
  NotConnected:
    "It is installed, or built in, but has never reached Veyra. Once it runs, it connects within half a minute.",
  Offline:
    "It has not polled Veyra for two minutes. Check that its container or service " +
    "runs; it reads and sends again once it does.",
  ConfigurationFailed:
    "Its Collector refused the settings Veyra sent and keeps running with its last ones. The card says why.",
  Unhealthy: "Its Collector reports a part that does not run, so some figures may be missing. The card says why.",
};

/**
 * What an agent's state means, for its question mark.
 *
 * @param agent - The agent.
 * @returns A sentence or two.
 */
function meaningOf(agent: Agent): string {
  return agent.installed
    ? stateMeanings[agent.state]
    : "It was added here, but no installer has used its code yet. Install it on a " +
        "machine in its network with a one-time code.";
}

/** What an agent's version state means, behind the question mark beside its chip (VEY-127). */
const versionMeanings: Record<"Outdated" | "Newer", string> = {
  Outdated:
    "Its Collector and supervisor were installed with an older Veyra. Each Veyra release names the version it " +
    "installs and tests; the programs already on a machine stay as they are until they are installed again.",
  Newer:
    "It runs a newer version than this Veyra installs and tests, which happens after Veyra was rolled back to an " +
    "earlier release. It may run settings this Veyra has not tested with it.",
};

/** Props for {@link VersionNotice}. */
interface VersionNoticeProps {
  /** The agent, whose version is not the one Veyra expects. */
  agent: Agent;
  /** Its version state, outdated or newer. */
  state: "Outdated" | "Newer";
  /** Veyra's address as the agent's machine reaches it. */
  origin: string;
}

/**
 * The systems an agent's update line is given for: the one its machine reports, or both while it has not said.
 *
 * @param agent - The agent.
 * @returns Windows, Linux, or both.
 */
function platformsOf(agent: Agent): InstallPlatform[] {
  if (!agent.operatingSystem) {
    return ["Windows", "Linux"];
  }

  return agent.operatingSystem.toLowerCase().includes("windows") ? ["Windows"] : ["Linux"];
}

/**
 * The line that says an agent runs another version than Veyra expects, with both, and how to make them match: an
 * agent in another network is installed again with a new code; the built-in one comes with Veyra's containers.
 *
 * @param props - The agent and its version state.
 * @returns The line.
 */
function VersionNotice({ agent, state, origin }: VersionNoticeProps) {
  const versions = `${state}: version ${agent.version ?? "unknown"}, Veyra expects ${agent.expectedVersion}.`;

  if (agent.placement === "BuiltIn") {
    return (
      <span className="monitor-why wait">
        {versions} The built-in agent's version moves with Veyra's containers, so the two should always match. Deploy
        Veyra again so its agent container is rebuilt with it.
      </span>
    );
  }

  const platforms = platformsOf(agent);

  return (
    <div className="monitor-update">
      <span className="monitor-why wait">
        {versions} {state === "Newer" && "This happens after Veyra was rolled back. "}
        Update it on its machine, as an administrator; its key, settings, and database servers stay, and if the new
        version does not keep running, the previous one comes back:
      </span>
      {platforms.map((platform) => (
        <CommandBlock key={platform} label={`Update on ${platform}`} text={updateCommand(platform, origin)} />
      ))}
      <span className="monitor-meta">
        On an Azure VM, <b>Run command</b> in the portal runs it without signing in to the machine:{" "}
        {platforms.map((platform) => (platform === "Windows" ? "RunPowerShellScript" : "RunShellScript")).join(" or ")}.
      </span>
    </div>
  );
}

/**
 * Settings → Agents (ADR 0019): Veyra's agents, each the official OpenTelemetry Collector that Veyra configures. The
 * built-in agent comes with Veyra; agents for other networks are added here and installed with a one-time code. Only
 * Admins add, install, change, or remove one; anyone else who opens Settings reads them (ADR 0047). Simple says in one
 * line how many agents there are and how many need you, and shows only those, with what to do, how the built-in agent
 * runs while it does not, and Add; Advanced adds the agents that run as they should (VEY-242).
 *
 * @returns The page's content, inside the Settings screen.
 */
export function AgentsPanel() {
  const [agents, setAgents] = useState<Agent[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());
  const [install, setInstall] = useState<OpenInstall | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const { mayChange } = useAdminOnly();
  const [mode] = useViewMode();

  const load = useCallback(
    () =>
      api
        .agents()
        .then((known) => {
          setAgents(known);
          setNow(new Date());
          setError(null);
        })
        .catch((failure: unknown) => setError(messageOf(failure))),
    [],
  );

  // An open install box asks more often, so the agent shows as connected moments after its installer finishes.
  const waiting = install !== null;

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), waiting ? waitingEvery : refreshEvery);

    return () => window.clearInterval(timer);
  }, [load, waiting]);

  async function newCode(agent: Agent) {
    try {
      const code = await api.newAgentCode(agent.id);
      setInstall({ agentId: agent.id, agentName: agent.name, code: code.code, expiresAt: code.expiresAt });
    } catch (failure) {
      setError(messageOf(failure));
    }
  }

  async function remove(agent: Agent) {
    try {
      await api.deleteAgent(agent.id);
      setRemoving(null);

      if (install?.agentId === agent.id) {
        setInstall(null);
      }

      await load();
    } catch (failure) {
      setError(messageOf(failure));
    }
  }

  const builtIn = agents?.find((agent) => agent.placement === "BuiltIn");
  const origin = window.location.origin;
  const needing = agents?.filter(needsYou) ?? [];
  // Red when one is broken; amber when the rest wait to be installed, to connect, or to be updated.
  const summaryTone = needing.some((agent) => wordsOf(agent).tone === "bad")
    ? "bad"
    : needing.length > 0
      ? "wait"
      : "ok";
  const guideOpen = builtIn === undefined || builtIn.state !== "Online";

  const installBox = (agentId: string) =>
    install?.agentId === agentId && (
      <InstallBox
        agentName={install.agentName}
        code={install.code}
        expiresAt={install.expiresAt}
        connected={agents?.some((agent) => agent.id === agentId && agent.state === "Online") ?? false}
        onDone={() => setInstall(null)}
      />
    );

  return (
    <div className="monitor" data-view={mode}>
      {agents && agents.length > 0 && (
        <p className={`monitor-summary ${summaryTone}`}>
          {agents.length} {agents.length === 1 ? "agent" : "agents"} ·{" "}
          {needing.length > 0 ? `${needing.length} ${needing.length === 1 ? "needs" : "need"} you` : "all online"}
          {" · "}
          <ShowInAdvanced>Show them</ShowInAdvanced>
        </p>
      )}

      {error && (
        <p className="settings-error" role="alert">
          {error}
        </p>
      )}

      {agents?.map((agent) => {
        const words = wordsOf(agent);
        const remote = agent.placement === "Remote";
        // An agent running another version than Veyra pins says so, with how to match them (VEY-127).
        const mismatch = agent.versionState === "Current" ? null : agent.versionState;
        const usage = agentUsage(agent.cpuCores, agent.memoryBytes);

        return (
          <Fragment key={agent.id}>
            <article
              className={[
                "monitor-card monitor-server",
                words.tone === "bad" && "bad",
                // The list is Advanced; Simple says how many need you and offers them (VEY-242).
                "advanced-only",
              ]
                .filter(Boolean)
                .join(" ")}
              aria-label={remote ? agent.name : "Built-in agent"}
            >
              <span className="monitor-icon">
                <HostIcon />
              </span>
              <div className="monitor-main">
                <b>{remote ? agent.name : "Built-in agent"}</b>
                <span className="monitor-meta">{agentLine(agent, now)}</span>
                {usage && <span className="monitor-meta">{usage}</span>}
                {agent.error && <span className="monitor-why bad">{agent.error}</span>}
                {mismatch && <VersionNotice agent={agent} state={mismatch} origin={origin} />}
                {!remote && agent.state === "NotConnected" && (
                  <span className="monitor-why wait">
                    Its container starts with Veyra and connects within half a minute. If it stays like this, check that
                    the agent container runs: see below.
                  </span>
                )}
                {remote && !agent.installed && (
                  <span className="monitor-why wait">Install it on a machine in its network with a one-time code.</span>
                )}
                {remote && agent.installed && (
                  <ReadOnlyFieldset>
                    <HostWatchForm key={agent.id} agent={agent} onSaved={() => void load()} />
                  </ReadOnlyFieldset>
                )}
                {removing === agent.id && (
                  <div className="monitor-remove">
                    <p>
                      Removing it revokes its key: it can no longer connect or send. Then uninstall it on its machine:
                    </p>
                    <CommandBlock label="Uninstall on Windows" text={uninstallCommand("Windows", origin)} />
                    <CommandBlock label="Uninstall on Linux" text={uninstallCommand("Linux", origin)} />
                  </div>
                )}
              </div>
              <div className="monitor-actions">
                <span className="monitor-state-help">
                  <StateChip label={words.label} tone={words.tone} />
                  <HelpTip label={words.label}>{meaningOf(agent)}</HelpTip>
                </span>
                {mismatch && (
                  <span className="monitor-state-help">
                    <StateChip label={mismatch} tone="wait" />
                    <HelpTip label={mismatch}>{versionMeanings[mismatch]}</HelpTip>
                  </span>
                )}
                {mayChange &&
                  remote &&
                  (!agent.installed || agent.state === "NotConnected" || agent.state === "Offline") && (
                    <button type="button" className="button small" onClick={() => void newCode(agent)}>
                      New code
                    </button>
                  )}
                {mayChange &&
                  remote &&
                  (removing === agent.id ? (
                    <>
                      <button type="button" className="button small danger" onClick={() => void remove(agent)}>
                        Remove {agent.name}
                      </button>
                      <button type="button" className="button small quiet" onClick={() => setRemoving(null)}>
                        Keep
                      </button>
                    </>
                  ) : (
                    <button type="button" className="button small quiet" onClick={() => setRemoving(agent.id)}>
                      Remove
                    </button>
                  ))}
              </div>
            </article>
            {installBox(agent.id)}
          </Fragment>
        );
      })}

      {/* How the built-in agent runs is Veyra's plumbing while it runs; it shows in Simple when it does not. */}
      {agents && (
        <div className={guideOpen ? undefined : "advanced-only"}>
          <BuiltInAgentGuide exists={builtIn !== undefined} open={guideOpen} />
        </div>
      )}

      {install && !agents?.some((agent) => agent.id === install.agentId) && installBox(install.agentId)}

      {mayChange && (
        <AddAgentCard
          onAdded={(added) => {
            setInstall({
              agentId: added.agent.id,
              agentName: added.agent.name,
              code: added.code,
              expiresAt: added.expiresAt,
            });
            void load();
          }}
        />
      )}
    </div>
  );
}
