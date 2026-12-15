import { Link } from "react-router";
import type { SilenceCause, SilenceDetails } from "../api/types";
import { formatClock } from "../logs/format";
import { ago } from "../settings/monitoringFormat";
import { databasePath, serverName } from "./ruleWords";
import "./silenceSeen.css";

/** Props for {@link SilenceSeen}. */
interface SilenceSeenProps {
  /** Why the server or host is silent, as the Veyra agent tells it now. */
  silence: SilenceDetails;
  /** The current time, for how long ago; the clock's in use. */
  now?: Date;
}

/** Each cause in the words a person reads first. */
const causeWords: Record<SilenceCause, string> = {
  unreachable: "Cannot reach the server",
  refused: "The server refuses the agent",
  "agent-stopped": "The Veyra agent stopped",
  "not-set-up": "The agent has never connected",
  "no-figures": "No figures arrive",
};

/** What each cause means, in one sentence. */
const causeMeaning: Record<SilenceCause, string> = {
  unreachable:
    "The agent runs, but its connection is refused or times out: the server, its service, or the way to it is down.",
  refused:
    "The server answers, but the login, a grant, or the certificate is refused. The server may be well; it is unwatched.",
  "agent-stopped":
    "The agent stopped connecting to Veyra, so nothing it reads arrives. Its machine may be down, or only the agent.",
  "not-set-up": "The agent that is to read it has not connected to Veyra since it was set up.",
  "no-figures": "No Veyra agent reads it, so nothing more is known: its machine or its own Collector stopped sending.",
};

/**
 * Why a database server or host stopped reporting (VEY-249), the same in every look: the cause as the Veyra agent sees
 * it, the error it logged, when the agent last polled and the figures last arrived, and for an agent that stopped, the
 * servers that went silent with it.
 *
 * @param props - Why, and the time now.
 * @returns The cause, its error, and what it reads.
 */
export function SilenceSeen({ silence, now = new Date() }: SilenceSeenProps) {
  return (
    <div className="silence-seen">
      <p className="silence-cause">
        <strong>{causeWords[silence.cause]}</strong>
      </p>
      <p className="silence-meaning">{causeMeaning[silence.cause]}</p>
      {silence.detail && <code className="silence-detail">{silence.detail}</code>}
      <p className="silence-when">
        {silence.lastFiguresAt
          ? `Last figures ${ago(silence.lastFiguresAt, now)}, at ${formatClock(silence.lastFiguresAt)}.`
          : "No figures have arrived."}
        {silence.agent && silence.agentLastSeenAt && ` ${silence.agent} polled ${ago(silence.agentLastSeenAt, now)}.`}
      </p>
      {silence.servers.length > 0 && (
        <>
          <p className="silence-meaning">Silent with it, read by this agent:</p>
          <ul className="silence-servers">
            {silence.servers.map((server) => (
              <li key={server}>
                <Link to={databasePath(server)}>{serverName(server)}</Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

/** What the panel shows, for its question mark. */
export const silenceHelp =
  "Why Veyra gets no figures, told now from the Veyra agent's own state: whether it cannot reach the server, the " +
  "server refuses it, or the agent itself stopped. While it is silent, its other alerts stay open.";
