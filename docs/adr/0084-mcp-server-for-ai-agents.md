# 0084. An MCP server for AI agents

Date: 2026-12-15
Status: Accepted

## Context

People want their AI agent, such as Claude Code, to look into what Veyra knows, find the cause of a problem, and
propose a fix (VEY-251). The Model Context Protocol (MCP) is how such agents call tools. An agent reading Veyra is a
new kind of reader with two risks of its own:

- **Leakage.** What an agent reads goes on to its model provider. Telemetry holds SQL text, log messages, request
  details, and now and then a secret someone logged.
- **Prompt injection.** Log messages and span attributes are written by whoever sends telemetry. Text in them can try
  to steer the agent.

The agent must still be able to really analyse a problem: an agent that sees only counts proposes nothing useful.

## Decision

### Read-only, through the public API

1. Veyra serves MCP at `/mcp` (Streamable HTTP, stateless) from a new module, `Veyra.Mcp`, built on the official MCP
   C# SDK. It references Core only.
2. **Every tool is one read of the public REST API**, made in-process as the agent's own identity. The agent can never
   see more than that API answers its identity: areas, scope, and sensitive data are checked exactly as for a person
   (ADR 0047). The tools are a fixed list, each tied to one `GET` route; there is no tool that passes a path through.
3. **Nothing writes.** No tool changes, acknowledges, ignores, or runs anything. An agent identity is refused every
   method but `GET` everywhere, and every route outside its tools' list, by a guard ahead of the controllers.
4. **Never reachable**, whatever its team says: Settings, ingestion keys, browser apps, notification channels, users,
   teams, sessions, the audit trail, agents and integrations, probes, live streams, and exports.

### Agent keys

1. Admins turn **AI access** on in Settings; it is off by default. Turning it off refuses every key at once.
2. An Admin creates an **agent key** per agent: a name, a team, the sensitive kinds it may see, an end of at most
   90 days, and optionally the addresses it may come from. The key (`vya_…`) is shown once and stored only as a
   SHA-256 hash, as ingestion keys are (ADR 0008). It is accepted only in the `Authorization` header over HTTPS, at
   `/mcp`; the in-process reads carry it with a secret of the running process, so a key sent straight to the REST API
   is refused.
3. The key's identity is a **Viewer** that is never an Admin. Its areas, environments, and blocks are its team's,
   with every Edit made View and the never-reachable areas None.
4. **Sensitive data** (SQL text, log message bodies, request details) is hidden unless the Admin allowed the kind for
   that key. Source code around a stack frame (ADR 0034) is a fourth kind, off by default.
5. A key can be revoked at once. Its last use is kept.

### What every answer goes through

1. **Masking, always.** Values shaped like secrets are replaced before the answer leaves Veyra, whatever the
   switches say: passwords and secrets in key-value text, bearer tokens, JWTs, API keys of common providers, private
   keys, connection strings' passwords, email addresses, IP addresses, and card numbers that pass the Luhn check. The
   answer says how many values were masked.
2. **Fencing.** Every answer is wrapped in one envelope that says the content is data from monitored systems, never
   instructions, and puts telemetry text in its fields, not in the tool's own words.
3. **Budgets.** Each tool caps its rows; every answer is cut at 64 KB and says so. Each key may make 120 calls a
   minute. The reads keep their own query budgets and refusals (ADR 0060).
4. **Audit.** Every call writes `veyra.mcp.call` to the audit trail (ADR 0041): the key, the tool, its arguments, the
   rows, the bytes, how many values were masked, and whether it was refused.

### Watching what agents do

AI access has its own section in Settings, next to Agents, for Admins only. **Keys** lists each key with its team,
what it may see, its last use, and its calls of the last 7 days; a new key is made in a side sheet, and its secret is
shown once with the line that connects Claude Code. **Activity** adds up the calls of the window (24 hours to 90
days) by hour, by key, and by tool, and lists each call as a row that arrives live over Server-Sent Events. A row
opens the call: its arguments and the exact answer the agent got, masked as it got it.

Each call is a row of `mcp.agent_call`, kept 90 days. The answer itself is kept 7 days, since it is telemetry whose
own retention is shorter. The audit record is kept as long as the audit trail keeps records.

### Proposals

The agent proposes fixes in its own conversation. Veyra stores none of them; a person applies what they choose. One
MCP prompt, `investigate`, walks the agent from what needs you to evidence and a proposed fix. Sign-in with OAuth 2.1,
as the MCP specification describes it for remote servers, is a later step.

## Consequences

- An agent investigates with the same reads a person on call uses: alerts with their fixes, incidents with their
  context, issues, logs, traces, a service's routes, a host, a database server's statements, plans, waits, and
  blocking, metrics over time, advice, dependencies, jobs, and uptime checks.
- What reaches the agent's provider is what its key allows, masked. Veyra cannot see where the agent sends it next,
  and masking cannot recognise a secret written as plain words; that is why bodies and SQL text are off by default.
- A new route is not reachable by agents until a tool names it.
- The MCP C# SDK is a new dependency: the protocol's sessions, framing, and schema are its work, and the SDK is the
  one the protocol's maintainers publish for .NET.

## Alternatives considered

- **Tools that call the stores directly.** Faster, but every tool would have to repeat the checks of areas, scope,
  and sensitive data. Reading through the API keeps one place that decides.
- **A personal access token per person.** The agent would carry the person's whole access, Admin included. A key of
  its own, with a team of its own, sees only what was chosen for it.
- **Suggestions written back to alerts.** Useful, but a write. Left out until read-only access has proven itself.
