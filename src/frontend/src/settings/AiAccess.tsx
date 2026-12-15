import { useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router";

import { api } from "../api/client";
import type { AgentActivityTotals, AgentCall, AgentKey, AgentKeyCreated, SettingsPage, Team } from "../api/types";
import { useAdminOnly } from "../session/useAdminOnly";
import { HelpTip } from "../ui/HelpTip";
import { RankedBars, TimeChart, type RankedItem, type TimeSeries } from "../ui/instruments";
import { useViewMode } from "../ui/ViewToggle";
import { ago } from "./monitoringFormat";
import "./aiAccess.css";

/** The setting that lets AI agents read Veyra at all (ADR 0084). */
export const aiAccessKey = "Veyra:Access:AiAccessEnabled";

/** The windows the Activity tab offers, in days. */
const windows: { days: number; label: string }[] = [
  { days: 1, label: "Last 24 hours" },
  { days: 7, label: "Last 7 days" },
  { days: 30, label: "Last 30 days" },
  { days: 90, label: "Last 90 days" },
];

/** How long a key may last, in days, as the server allows (at most 90). */
const lifetimes = [7, 30, 90];

/** The kinds of sensitive data a key may also see, each off unless an Admin allows it. */
const sensitive = [
  { field: "showSqlText", label: "SQL text and plans", short: "SQL text" },
  { field: "showLogBodies", label: "Log message bodies", short: "Log bodies" },
  { field: "showRequestDetails", label: "Request details (URLs, user IDs, headers)", short: "Request details" },
  { field: "showSourceCode", label: "Source code", short: "Source code" },
] as const;

/** One of the sensitive switches of a key. */
type SensitiveField = (typeof sensitive)[number]["field"];

/** The message of anything thrown. */
function messageOf(failure: unknown): string {
  return failure instanceof Error ? failure.message : String(failure);
}

/** A size in bytes, as KB or MB. */
export function size(bytes: number): string {
  if (bytes >= 1_000_000) {
    return `${(bytes / 1_000_000).toFixed(1)} MB`;
  }

  return bytes >= 1_000 ? `${Math.round(bytes / 1_024)} KB` : `${(bytes / 1_024).toFixed(1)} KB`;
}

/** A count with thousands separated. */
function count(value: number): string {
  return value.toLocaleString("en-US");
}

/** A call's time of day, as the list shows it. */
function clock(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

/** An answer as JSON laid out for reading; the text itself, when it is not JSON. Copy keeps the exact text. */
function readable(answer: string): string {
  try {
    return JSON.stringify(JSON.parse(answer), null, 2);
  } catch {
    return answer;
  }
}

/** What a call asked for, in a few words: its arguments' values. */
function askedFor(call: AgentCall): string {
  try {
    const values = Object.values(JSON.parse(call.arguments) as Record<string, unknown>).filter(
      (value) => value !== null && value !== undefined && value !== "",
    );

    return values.length > 0 ? values.map(String).join(" · ") : "—";
  } catch {
    return call.arguments;
  }
}

/**
 * Settings → AI access (ADR 0084): the switch that lets AI agents read Veyra over MCP, the AI agent keys, and what
 * every key did, added up and live. Keys are made in a side sheet and their secret is shown once; a call opens to show
 * exactly what the agent got. The tab, the window, and the filters are in the address. Simple shows the switch, the
 * keys, four figures, and the calls; Advanced adds calls per hour, by key, by tool, and the filters.
 *
 * @returns The section's content, inside the Settings screen.
 */
export function AiAccess() {
  const [params, setParams] = useSearchParams();
  const [mode] = useViewMode();
  const tab = params.get("tab") === "activity" ? "activity" : "keys";
  const [settings, setSettings] = useState<SettingsPage | null>(null);
  const [keys, setKeys] = useState<AgentKey[] | null>(null);
  const [teams, setTeams] = useState<Team[]>([]);
  const [week, setWeek] = useState<AgentActivityTotals | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadKeys = useCallback(() => {
    const weekly = new URLSearchParams({ days: "7" });

    return Promise.all([api.agentKeys(), api.agentActivityTotals(weekly)])
      .then(([listed, totals]) => {
        setKeys(listed);
        setWeek(totals);
      })
      .catch((failure: unknown) => setError(messageOf(failure)));
  }, []);

  useEffect(() => {
    api
      .settings()
      .then(setSettings)
      .catch((failure: unknown) => setError(messageOf(failure)));
    api
      .listTeams()
      .then(setTeams)
      .catch(() => setTeams([]));
    void loadKeys();
  }, [loadKeys]);

  function open(next: "keys" | "activity", key: string | null = null) {
    const changed = new URLSearchParams(params);
    changed.set("tab", next);
    changed.delete("call");

    if (key) {
      changed.set("key", key);
    }

    setParams(changed);
  }

  const active = keys?.filter((key) => key.state === "active").length ?? 0;

  return (
    <div className="monitor ai-access" data-view={mode}>
      <AccessSwitch page={settings} onSaved={setSettings} onError={setError} active={active} />

      {error && (
        <p className="settings-error" role="alert">
          {error}
        </p>
      )}

      <div className="ai-tabs" role="tablist" aria-label="AI access">
        <button type="button" role="tab" aria-selected={tab === "keys"} onClick={() => open("keys")}>
          Keys <small>{keys?.length ?? "…"}</small>
        </button>
        <button type="button" role="tab" aria-selected={tab === "activity"} onClick={() => open("activity")}>
          Activity <small>{week ? `${count(week.calls)} in 7 days` : "…"}</small>
        </button>
      </div>

      {tab === "keys" ? (
        <KeysTab keys={keys} teams={teams} week={week} onChanged={loadKeys} onActivity={(id) => open("activity", id)} />
      ) : (
        <ActivityTab keys={keys ?? []} />
      )}
    </div>
  );
}

/** Props for {@link AccessSwitch}. */
interface AccessSwitchProps {
  /** The settings, or null while they load. */
  page: SettingsPage | null;
  /** Called with the settings after a save. */
  onSaved: (page: SettingsPage) => void;
  /** Called when the save fails. */
  onError: (message: string) => void;
  /** How many keys work now. */
  active: number;
}

/** The switch that lets AI agents read Veyra, saved at once like any setting (ADR 0017). */
function AccessSwitch({ page, onSaved, onError, active }: AccessSwitchProps) {
  const { mayChange } = useAdminOnly();
  const [busy, setBusy] = useState(false);
  const on = page?.settings.find((setting) => setting.key === aiAccessKey)?.value === "true";

  async function flip() {
    if (!page) {
      return;
    }

    setBusy(true);

    try {
      onSaved(await api.saveSettings(page.version, [{ key: aiAccessKey, value: on ? "false" : "true" }], true));
    } catch (failure) {
      onError(messageOf(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="monitor-card ai-switch" aria-label="AI access">
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label="Let AI agents read Veyra"
        className={`ai-toggle${on ? " on" : ""}`}
        disabled={!page || busy || !mayChange}
        onClick={() => void flip()}
      />
      <div>
        <b>Let AI agents read Veyra</b>{" "}
        <span className={`ai-state ${on ? "ok" : "off"}`}>
          {on ? `On · ${active} ${active === 1 ? "key" : "keys"} in use` : "Off"}
        </span>
        <p>
          Each key reads only what its team allows, never changes anything, and every call is recorded under Activity.
          Turning it off stops every key at once. Agents connect at <code>{window.location.origin}/mcp</code>.
        </p>
      </div>
      <HelpTip label="AI access">
        AI agents such as Claude Code read Veyra over MCP with an AI agent key, to find what is wrong and propose fixes
        in their own chat. Every tool only reads, through the same checks as a person of the key&apos;s team. Secrets,
        tokens, emails, card numbers, and addresses are masked in every answer, and answers are marked as data, never
        instructions.
      </HelpTip>
    </section>
  );
}

/** Props for {@link KeysTab}. */
interface KeysTabProps {
  /** The keys, or null while they load. */
  keys: AgentKey[] | null;
  /** The teams a key may read as. */
  teams: Team[];
  /** The last 7 days, for each key's calls. */
  week: AgentActivityTotals | null;
  /** Loads the keys again. */
  onChanged: () => Promise<void>;
  /** Opens Activity for one key. */
  onActivity: (id: string) => void;
}

/** The AI agent keys: each one's team, what it may also see, its networks, use, and end; make and revoke. */
function KeysTab({ keys, teams, week, onChanged, onActivity }: KeysTabProps) {
  const { mayChange } = useAdminOnly();
  const [making, setMaking] = useState(false);
  const [created, setCreated] = useState<AgentKeyCreated | null>(null);
  const [revoking, setRevoking] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now] = useState(() => new Date());
  const teamName = (id: string) => teams.find((team) => team.id === id)?.name ?? "a removed team";
  const callsOf = (id: string) => week?.agents.find((agent) => agent.key === id)?.calls ?? 0;

  async function revoke(id: string) {
    try {
      await api.revokeAgentKey(id);
      setRevoking(null);
      await onChanged();
    } catch (failure) {
      setError(messageOf(failure));
    }
  }

  return (
    <>
      <div className="monitor-bar">
        <p className="ai-intro">
          An AI agent key lets one agent read as one team, for at most 90 days. Its secret is shown once.
        </p>
        {mayChange && (
          <div className="monitor-adds">
            <button type="button" className="button primary" onClick={() => setMaking(true)}>
              + New key
            </button>
          </div>
        )}
      </div>

      {error && (
        <p className="settings-error" role="alert">
          {error}
        </p>
      )}

      {created && <SecretCard created={created} onDone={() => setCreated(null)} />}

      {keys?.length === 0 && !created && (
        <div className="monitor-card monitor-empty">
          <b>No AI agent key yet</b>
          <p>
            Make a key for each agent, such as Claude Code on your machine. Choose the team whose view it gets; it sees
            nothing sensitive unless you allow it.
          </p>
        </div>
      )}

      {keys && keys.length > 0 && (
        <div className="monitor-card ai-table-card">
          <table className="ai-table" aria-label="AI agent keys">
            <thead>
              <tr>
                <th scope="col">Key</th>
                <th scope="col">Reads as team</th>
                <th scope="col">May also see</th>
                <th scope="col">Networks</th>
                <th scope="col">Last used</th>
                <th scope="col">Calls, 7 days</th>
                <th scope="col">Ends</th>
                <th scope="col">
                  <span className="visually-hidden">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {keys.map((key) => {
                const allowed = sensitive.filter((kind) => key[kind.field]);

                return (
                  <tr key={key.id} className={key.state === "active" ? undefined : "ai-faded"}>
                    <th scope="row">
                      <b>{key.name}</b>
                      <span className="ai-mono">{key.displayPrefix}…</span>
                    </th>
                    <td>{teamName(key.teamId)}</td>
                    <td>
                      {allowed.length === 0 ? (
                        <span className="ai-faint">nothing sensitive</span>
                      ) : (
                        allowed.map((kind) => (
                          <span key={kind.field} className="ai-chip">
                            {kind.short}
                          </span>
                        ))
                      )}
                    </td>
                    <td className="ai-mono" data-label="Networks">
                      {key.allowedNetworks.length > 0 ? key.allowedNetworks.join(", ") : "any"}
                    </td>
                    <td data-label="Last used">{key.lastUsedAt ? ago(key.lastUsedAt, now) : "never"}</td>
                    <td data-label="Calls, 7 days">{count(callsOf(key.id))}</td>
                    <td data-label="Ends">
                      {key.state === "active" ? (
                        new Date(key.expiresAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" })
                      ) : (
                        <span className="ai-chip">{key.state === "revoked" ? "Revoked" : "Expired"}</span>
                      )}
                    </td>
                    <td className="ai-actions">
                      <button type="button" className="button small quiet" onClick={() => onActivity(key.id)}>
                        Activity
                      </button>
                      {mayChange &&
                        key.state === "active" &&
                        (revoking === key.id ? (
                          <>
                            <button type="button" className="button small danger" onClick={() => void revoke(key.id)}>
                              Revoke it
                            </button>
                            <button type="button" className="button small quiet" onClick={() => setRevoking(null)}>
                              Keep
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            className="button small quiet"
                            aria-label={`Revoke ${key.name}`}
                            onClick={() => setRevoking(key.id)}
                          >
                            Revoke
                          </button>
                        ))}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <section className="monitor-card monitor-install advanced-only" aria-label="Connect an agent">
        <h3>Connect an agent</h3>
        <div className="monitor-code">
          <pre>{`claude mcp add --transport http veyra ${window.location.origin}/mcp \\\n  --header "Authorization: Bearer <the key>"`}</pre>
        </div>
        <p>
          Any MCP client works: Claude Code, Claude Desktop, Cursor, VS Code. <code>docs/guides/ai-agents.md</code> has
          each one.
        </p>
      </section>

      {making && (
        <NewKeySheet
          teams={teams}
          onClose={() => setMaking(false)}
          onCreated={(made) => {
            setMaking(false);
            setCreated(made);
            void onChanged();
          }}
        />
      )}
    </>
  );
}

/** Props for {@link SecretCard}. */
interface SecretCardProps {
  /** The new key and its secret. */
  created: AgentKeyCreated;
  /** Hides the secret for good. */
  onDone: () => void;
}

/** A new key's secret, shown once, with how to connect. */
function SecretCard({ created, onDone }: SecretCardProps) {
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(created.secret);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2_000);
    } catch {
      setFailed(true);
    }
  }

  return (
    <section className="monitor-card monitor-install" aria-label={`The secret of ${created.key.name}`}>
      <h3>The secret of {created.key.name}</h3>
      <p>Copy it now: Veyra keeps only its hash and never shows it again. Lost it? Revoke the key and make another.</p>
      <div className="monitor-code">
        <button type="button" className="link-button" aria-label="Copy the secret" onClick={() => void copy()}>
          {copied ? "Copied" : "Copy"}
        </button>
        <pre aria-label="Secret">{created.secret}</pre>
      </div>
      {failed && <p role="alert">The browser did not allow copying. Select the secret and copy it by hand.</p>}
      <div>
        <button type="button" className="button small" onClick={onDone}>
          I copied it
        </button>
      </div>
    </section>
  );
}

/** Props for {@link NewKeySheet}. */
interface NewKeySheetProps {
  /** The teams a key may read as. */
  teams: Team[];
  /** Closes the sheet. */
  onClose: () => void;
  /** Called with the new key and its secret. */
  onCreated: (created: AgentKeyCreated) => void;
}

/** The side sheet that makes an AI agent key: its name, team, lifetime, what it may also see, and its networks. */
function NewKeySheet({ teams, onClose, onCreated }: NewKeySheetProps) {
  const titleId = useId();
  const first = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("");
  const [picked, setTeamId] = useState<string | null>(null);
  // The first team until one is picked; the teams may arrive after the sheet opens.
  const teamId = picked ?? teams[0]?.id ?? "";
  const [days, setDays] = useState(30);
  const [allowed, setAllowed] = useState<Record<SensitiveField, boolean>>({
    showSqlText: false,
    showLogBodies: false,
    showRequestDetails: false,
    showSourceCode: false,
  });
  const [networks, setNetworks] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    first.current?.focus();
  }, []);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
      }
    }

    window.addEventListener("keydown", onKey);

    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function create(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);

    try {
      onCreated(
        await api.createAgentKey({
          name: name.trim(),
          teamId,
          ...allowed,
          expiresInDays: days,
          allowedNetworks: networks
            .split(/[\s,]+/)
            .map((network) => network.trim())
            .filter((network) => network.length > 0),
        }),
      );
    } catch (failure) {
      setError(messageOf(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="monitor-shade" aria-hidden="true" onClick={onClose} />
      <aside className="monitor-panel" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <header className="monitor-panel-head">
          <h2 id={titleId}>New AI agent key</h2>
          <button type="button" className="button small quiet" onClick={onClose}>
            Close
          </button>
        </header>
        <form className="monitor-panel-body" onSubmit={(event) => void create(event)}>
          <div className="monitor-panel-steps ai-form">
            <label className="monitor-field wide">
              <span>Name</span>
              <input
                ref={first}
                value={name}
                required
                maxLength={100}
                placeholder="Claude Code · Ana"
                onChange={(event) => setName(event.target.value)}
              />
            </label>
            <label className="monitor-field wide">
              <span>Reads as team</span>
              <select value={teamId} required onChange={(event) => setTeamId(event.target.value)}>
                {teams.map((team) => (
                  <option key={team.id} value={team.id}>
                    {team.name}
                  </option>
                ))}
              </select>
              <small>
                The agent sees what this team sees: its areas, environments, and things. Never Settings, people, or the
                audit trail.
              </small>
            </label>
            <fieldset className="ai-lifetimes">
              <legend>Lasts</legend>
              {lifetimes.map((lifetime) => (
                <label key={lifetime} className={days === lifetime ? "on" : undefined}>
                  <input type="radio" name="lifetime" checked={days === lifetime} onChange={() => setDays(lifetime)} />
                  {lifetime} days
                </label>
              ))}
            </fieldset>
            <fieldset className="ai-sensitive">
              <legend>May also see (off unless you allow it, and only if the team may)</legend>
              {sensitive.map((kind) => (
                <label key={kind.field}>
                  <span>{kind.label}</span>
                  <input
                    type="checkbox"
                    checked={allowed[kind.field]}
                    onChange={(event) => setAllowed({ ...allowed, [kind.field]: event.target.checked })}
                  />
                </label>
              ))}
              <small>
                Secrets, tokens, emails, card numbers, and addresses are masked in every answer, whatever is allowed
                here.
              </small>
            </fieldset>
            <label className="monitor-field wide">
              <span>Only from networks (optional)</span>
              <input
                value={networks}
                placeholder="10.0.0.0/8, 203.0.113.7"
                onChange={(event) => setNetworks(event.target.value)}
              />
            </label>
            {error && (
              <p className="settings-error" role="alert">
                {error}
              </p>
            )}
          </div>
          <div className="monitor-panel-foot">
            <button type="submit" className="button primary" disabled={busy || !teamId}>
              Create key
            </button>
            <button type="button" className="button quiet" onClick={onClose}>
              Cancel
            </button>
          </div>
        </form>
      </aside>
    </>
  );
}

/** Props for {@link ActivityTab}. */
interface ActivityTabProps {
  /** The keys, for the key filter. */
  keys: AgentKey[];
}

/**
 * What the keys did over a window, as the server adds it up and lists it, filtered on the server; new calls arrive
 * live over a server-sent stream unless paused, and a call opens to show exactly what the agent got.
 */
function ActivityTab({ keys }: ActivityTabProps) {
  const [params, setParams] = useSearchParams();
  const days = windows.find((choice) => String(choice.days) === params.get("days"))?.days ?? 1;
  const key = params.get("key");
  const tool = params.get("tool");
  const outcome = params.get("outcome");
  const opened = params.get("call");
  const [totals, setTotals] = useState<AgentActivityTotals | null>(null);
  const [calls, setCalls] = useState<AgentCall[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  const [paused, setPaused] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const query = useMemo(() => {
    const asked = new URLSearchParams({ days: String(days) });

    for (const [name, value] of [
      ["key", key],
      ["tool", tool],
      ["outcome", outcome],
    ] as const) {
      if (value) {
        asked.set(name, value);
      }
    }

    return asked;
  }, [days, key, tool, outcome]);

  useEffect(() => {
    const controller = new AbortController();
    const totalsQuery = new URLSearchParams({ days: String(days) });

    if (key) {
      totalsQuery.set("key", key);
    }

    Promise.all([api.agentActivityTotals(totalsQuery, controller.signal), api.agentCalls(query, controller.signal)])
      .then(([added, page]) => {
        setTotals(added);
        setCalls(page.items);
        setNext(page.nextCursor);
        setError(null);
      })
      .catch((failure: unknown) => {
        if (!controller.signal.aborted) {
          setError(messageOf(failure));
        }
      });

    return () => controller.abort();
  }, [days, key, query]);

  // New calls arrive as they happen; one that the filters would not list is left out, as the server would.
  useEffect(() => {
    if (paused || typeof EventSource !== "function") {
      return undefined;
    }

    const source = new EventSource("/api/v1/agent-activity/live", { withCredentials: true });

    source.addEventListener("call", (event) => {
      try {
        const call = JSON.parse((event as MessageEvent<string>).data) as AgentCall;

        if ((key && call.keyId !== key) || (tool && call.tool !== tool) || (outcome && call.outcome !== outcome)) {
          return;
        }

        setCalls((listed) => [call, ...(listed ?? [])]);
        setFresh((marked) => new Set(marked).add(call.id));
      } catch {
        // A line the browser could not read is skipped.
      }
    });

    return () => source.close();
  }, [paused, key, tool, outcome]);

  function choose(name: string, value: string | null) {
    const changed = new URLSearchParams(params);

    if (value) {
      changed.set(name, value);
    } else {
      changed.delete(name);
    }

    setParams(changed);
  }

  async function more() {
    if (!next) {
      return;
    }

    try {
      const page = await api.agentCalls(new URLSearchParams([...query, ["cursor", next]]));
      setCalls((listed) => [...(listed ?? []), ...page.items]);
      setNext(page.nextCursor);
    } catch (failure) {
      setError(messageOf(failure));
    }
  }

  const tools = totals?.tools.map((group) => group.name) ?? [];

  return (
    <>
      <div className="ai-filters">
        <label className="advanced-only">
          <span className="visually-hidden">Window</span>
          <select value={days} onChange={(event) => choose("days", event.target.value)}>
            {windows.map((choice) => (
              <option key={choice.days} value={choice.days}>
                {choice.label}
              </option>
            ))}
          </select>
        </label>
        <label className="advanced-only">
          <span className="visually-hidden">Key</span>
          <select value={key ?? ""} onChange={(event) => choose("key", event.target.value || null)}>
            <option value="">All keys</option>
            {keys.map((choice) => (
              <option key={choice.id} value={choice.id}>
                {choice.name}
              </option>
            ))}
          </select>
        </label>
        <label className="advanced-only">
          <span className="visually-hidden">Tool</span>
          <select value={tool ?? ""} onChange={(event) => choose("tool", event.target.value || null)}>
            <option value="">All tools</option>
            {tools.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label className="advanced-only">
          <span className="visually-hidden">Outcome</span>
          <select value={outcome ?? ""} onChange={(event) => choose("outcome", event.target.value || null)}>
            <option value="">Any outcome</option>
            <option value="answered">Answered</option>
            <option value="refused">Refused</option>
            <option value="failed">Failed</option>
          </select>
        </label>
        <span className={`ai-live${paused ? " paused" : ""}`}>
          <span className="ai-pulse" aria-hidden="true" />
          {paused ? "Paused" : "Live · new calls appear as they happen"}
        </span>
        <button type="button" className="button small quiet" onClick={() => setPaused(!paused)}>
          {paused ? "Resume" : "Pause"}
        </button>
      </div>

      {error && (
        <p className="settings-error" role="alert">
          {error}
        </p>
      )}

      {totals && (
        <div className="ai-figures">
          <Figure label="Calls" value={count(totals.calls)} onOpen={() => choose("outcome", null)}>
            {`${totals.agents.length} ${totals.agents.length === 1 ? "key" : "keys"} · ${totals.tools.length} tools used`}
          </Figure>
          <Figure
            label="Refused"
            value={count(totals.refused + totals.failed)}
            tone={totals.refused + totals.failed > 0 ? "wait" : undefined}
            onOpen={() => choose("outcome", "refused")}
          >
            {totals.failed > 0 ? `${count(totals.failed)} Veyra could not answer` : "not allowed or wrong arguments"}
          </Figure>
          <Figure label="Data read" value={size(totals.bytes)}>
            {`${count(totals.rows)} rows`}
          </Figure>
          <Figure label="Masked values" value={count(totals.masked)}>
            secrets and personal data the agents never saw
          </Figure>
        </div>
      )}

      {totals && (
        <div className="ai-breakdowns advanced-only">
          <Hours totals={totals} days={days} />
          <Ranked title="By key" groups={totals.agents} onPick={(id) => choose("key", id)} />
          <Ranked title="By tool" groups={totals.tools} onPick={(name) => choose("tool", name)} mono />
        </div>
      )}

      {calls && (
        <div className="monitor-card ai-table-card">
          <table className="ai-table ai-calls" aria-label="Calls">
            <thead>
              <tr>
                <th scope="col">Time</th>
                <th scope="col">Key</th>
                <th scope="col">Tool</th>
                <th scope="col" className="advanced-only">
                  Asked for
                </th>
                <th scope="col">Rows</th>
                <th scope="col">Size</th>
                <th scope="col">Masked</th>
                <th scope="col" className="advanced-only">
                  Took
                </th>
                <th scope="col">Outcome</th>
              </tr>
            </thead>
            <tbody>
              {calls.length === 0 && (
                <tr>
                  <td colSpan={9} className="ai-faint">
                    No calls in this window. Once an agent connects with a key, each call shows here as it happens.
                  </td>
                </tr>
              )}
              {calls.map((call) => (
                <tr
                  key={call.id}
                  className={[fresh.has(call.id) ? "ai-new" : "", opened === call.id ? "ai-open" : ""].join(" ").trim()}
                >
                  <td className="ai-mono">{clock(call.at)}</td>
                  <td>{call.keyName}</td>
                  <td>
                    <button
                      type="button"
                      className="link-button ai-mono"
                      aria-label={`Open the call to ${call.tool} at ${clock(call.at)}`}
                      onClick={() => choose("call", call.id)}
                    >
                      {call.tool}
                    </button>
                  </td>
                  <td className="ai-mono ai-faint advanced-only">{askedFor(call)}</td>
                  <td>{count(call.rows)}</td>
                  <td>{size(call.bytes)}</td>
                  <td>{count(call.masked)}</td>
                  <td className="advanced-only">{call.durationMs} ms</td>
                  <td>
                    <span className={`ai-outcome ${call.outcome}`}>{call.outcome}</span>
                    {call.truncated && <span className="ai-faint"> cut</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {next && (
            <button type="button" className="button small quiet ai-more" onClick={() => void more()}>
              Show older calls
            </button>
          )}
        </div>
      )}

      {opened && <CallSheet id={opened} onClose={() => choose("call", null)} onKey={(id) => choose("key", id)} />}
    </>
  );
}

/** Props for {@link Figure}. */
interface FigureProps {
  /** What it counts. */
  label: string;
  /** The value. */
  value: string;
  /** What it is made of, in a few words. */
  children: string;
  /** Its tone, when it needs care. */
  tone?: "wait";
  /** Opens the calls behind it, when it has any. */
  onOpen?: () => void;
}

/** One of the four figures, opening the calls behind it when clicked. */
function Figure({ label, value, children, tone, onOpen }: FigureProps) {
  const body = (
    <>
      <span className="ai-figure-label">{label}</span>
      <b className={tone}>{value}</b>
      <small>{children}</small>
    </>
  );

  return (
    <div className="monitor-card ai-figure" data-figure>
      {onOpen ? (
        <button type="button" className="ai-figure-open" onClick={onOpen}>
          {body}
        </button>
      ) : (
        body
      )}
      <span className="ai-figure-help">
        <HelpTip label={label}>
          {label === "Calls" && "Every call the agents made to a tool in the window, answered or not."}
          {label === "Refused" &&
            "Calls Veyra refused: a read the key's team may not make, source code the key may not read, or arguments a tool does not take. Opens the refused calls."}
          {label === "Data read" &&
            "The size of everything the agents got, after masking and cutting answers to 64 KB."}
          {label === "Masked values" &&
            "Values shaped like secrets, tokens, emails, card numbers, or addresses, replaced before the answer left Veyra."}
        </HelpTip>
      </span>
    </div>
  );
}

/**
 * The calls of the window as evenly spaced steps for the chart: hours up to 7 days, days beyond. The server sends
 * only the hours that had calls; the steps between are zero.
 *
 * @param totals - What the server added up.
 * @param days - The window, in days.
 * @param now - The window's end.
 * @returns The answered and the refused calls per step, oldest first.
 */
export function callSteps(totals: AgentActivityTotals, days: number, now: Date): TimeSeries[] {
  const hour = 3_600_000;
  const step = days <= 7 ? hour : 24 * hour;
  const last = Math.floor(now.getTime() / step) * step;
  const count = Math.round((days * 24 * hour) / step);
  const answered = new Map<number, number>();
  const refused = new Map<number, number>();

  for (const entry of totals.hours) {
    const at = Math.floor(new Date(entry.hour).getTime() / step) * step;
    answered.set(at, (answered.get(at) ?? 0) + entry.calls - entry.refused);
    refused.set(at, (refused.get(at) ?? 0) + entry.refused);
  }

  const starts = Array.from({ length: count }, (_, index) => last - (count - 1 - index) * step);

  return [
    {
      name: "Answered",
      color: "var(--accent)",
      points: starts.map((at) => ({ at: new Date(at).toISOString(), value: answered.get(at) ?? 0 })),
    },
    {
      name: "Refused",
      color: "var(--histogram-error)",
      points: starts.map((at) => ({ at: new Date(at).toISOString(), value: refused.get(at) ?? 0 })),
    },
  ];
}

/** Calls over the window, answered and refused stacked; the step under the pointer or the keyboard says its counts. */
function Hours({ totals, days }: { totals: AgentActivityTotals; days: number }) {
  const [now] = useState(() => new Date());
  const series = useMemo(() => callSteps(totals, days, now), [totals, days, now]);

  return (
    <section className="monitor-card ai-hours" aria-label={days <= 7 ? "Calls per hour" : "Calls per day"}>
      <header>
        <h3>{days <= 7 ? "Calls per hour" : "Calls per day"}</h3>
        <HelpTip label="Calls over time">
          The calls of each {days <= 7 ? "hour" : "day"} in the window, answered and refused. Point at a bar, or move to
          it with the keyboard, to read it.
        </HelpTip>
      </header>
      <TimeChart
        title={days <= 7 ? "Calls per hour" : "Calls per day"}
        series={series}
        kind="bars"
        height={110}
        format={(value) => `${count(value)} calls`}
      />
    </section>
  );
}

/** Props for {@link Ranked}. */
interface RankedProps {
  /** Its title. */
  title: string;
  /** The groups, the most calls first, as the server ranked them. */
  groups: AgentActivityTotals["agents"];
  /** Filters the calls to one group. */
  onPick: (key: string) => void;
  /** Whether the names are code, such as tools. */
  mono?: boolean;
}

/** The calls by key or by tool, each bar opening its calls. */
function Ranked({ title, groups, onPick, mono = false }: RankedProps) {
  const items: RankedItem[] = groups.slice(0, 8).map((group) => ({
    key: group.key,
    label: group.name,
    value: group.calls,
    detail: group.refused > 0 ? `${count(group.refused)} refused` : undefined,
    tone: group.refused > 0 ? "warning" : undefined,
  }));

  return (
    <section className="monitor-card ai-ranked" aria-label={title}>
      <header>
        <h3>{title}</h3>
        <HelpTip label={title}>
          The calls of the window {title === "By key" ? "per AI agent key" : "per tool"}, the most first. Click one to
          see only its calls.
        </HelpTip>
      </header>
      <RankedBars
        title={title}
        items={items}
        mono={mono}
        format={(value) => `${count(value)} calls`}
        bar={(item) => ({ onOpen: () => onPick(item.key), says: "Click for only these calls" })}
      />
    </section>
  );
}

/** Props for {@link CallSheet}. */
interface CallSheetProps {
  /** The call. */
  id: string;
  /** Closes the sheet. */
  onClose: () => void;
  /** Shows only this key's calls. */
  onKey: (id: string) => void;
}

/** One call in a side sheet: what was asked, what was read, and exactly what the agent got, while it is kept. */
function CallSheet({ id, onClose, onKey }: CallSheetProps) {
  const titleId = useId();
  const [call, setCall] = useState<AgentCall | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();

    api
      .agentCall(id, controller.signal)
      .then(setCall)
      .catch((failure: unknown) => {
        if (!controller.signal.aborted) {
          setError(messageOf(failure));
        }
      });

    return () => controller.abort();
  }, [id]);

  useEffect(() => {
    function onEscape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
      }
    }

    window.addEventListener("keydown", onEscape);

    return () => window.removeEventListener("keydown", onEscape);
  }, [onClose]);

  return (
    <>
      <div className="monitor-shade" aria-hidden="true" onClick={onClose} />
      <aside className="monitor-panel" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <header className="monitor-panel-head">
          <h2 id={titleId}>{call ? `${call.tool} · ${clock(call.at)}` : "The call"}</h2>
          <button type="button" className="button small quiet" onClick={onClose}>
            Close
          </button>
        </header>
        <div className="monitor-panel-body">
          <div className="monitor-panel-steps ai-call">
            {error && (
              <p className="settings-error" role="alert">
                {error}
              </p>
            )}
            {call && (
              <>
                <dl className="ai-kv">
                  <dt>Key</dt>
                  <dd>{call.keyName}</dd>
                  <dt>Asked for</dt>
                  <dd className="ai-mono">{call.arguments}</dd>
                  <dt>Outcome</dt>
                  <dd>
                    <span className={`ai-outcome ${call.outcome}`}>{call.outcome}</span> · status {call.status}
                  </dd>
                  <dt>Answer</dt>
                  <dd>
                    {count(call.rows)} rows · {size(call.bytes)}
                    {call.truncated ? ", cut to fit" : ""} · {count(call.masked)} values masked · {call.durationMs} ms
                  </dd>
                </dl>
                <h3 className="ai-answer-title">Exactly what the agent got · kept 7 days</h3>
                {call.answer ? (
                  <pre className="ai-answer" tabIndex={0} aria-label="What the agent got">
                    {readable(call.answer)}
                  </pre>
                ) : (
                  <p className="ai-faint">
                    Past 7 days: what the agent got is no longer kept. The call itself stays 90 days, and in the audit
                    trail.
                  </p>
                )}
                <p className="ai-faint">
                  The call is also in the audit trail as <code>veyra.mcp.call</code>.
                </p>
              </>
            )}
          </div>
          {call && (
            <div className="monitor-panel-foot">
              {call.answer && (
                <button
                  type="button"
                  className="button small"
                  onClick={() => void navigator.clipboard.writeText(call.answer ?? "")}
                >
                  Copy
                </button>
              )}
              <button type="button" className="button small quiet" onClick={() => onKey(call.keyId)}>
                This key&apos;s calls
              </button>
            </div>
          )}
        </div>
      </aside>
    </>
  );
}
