# AI agents

Veyra has an MCP server, so an AI agent such as Claude Code can read what Veyra knows, find the cause of a problem,
and propose a fix (ADR 0084). The agent only reads: it never changes anything in Veyra, and what it proposes stays in
its own conversation for a person to apply.

This page covers turning AI access on, making a key, connecting an agent, what the agent can and cannot see, and
watching what it does.

## Turn it on and make a key

1. As an Admin, open **Settings → AI access** and turn on **Let AI agents read Veyra**. It is off on a new install.
   Turning it off later stops every key at once.
2. On **Keys**, choose **New key** and fill in:
   - **Name**: who and what, such as `Claude Code · Ana`. Activity shows calls under this name.
   - **Reads as team**: the agent sees what this team sees: its areas, environments, and things. Pick a team made
     for the agent if it should see less than a person does (see [Teams and access](teams-and-access.md)).
   - **Lasts**: 7, 30, or 90 days. A key never lasts longer than 90 days.
   - **May also see**: SQL text and plans, log message bodies, request details, and source code. Each is off unless
     you allow it, and only works if the team may see it too.
   - **Only from networks**: optionally, the addresses or networks the agent may connect from.
3. Copy the key (`vya_…`). It is shown once; Veyra keeps only its hash.

## Connect an agent

The server is at `https://<your Veyra>/mcp` and speaks Streamable HTTP. The key goes in the `Authorization` header.
Keep the key in an environment variable or your client's secret store, not in a file you commit.

**Claude Code**

```bash
claude mcp add --transport http veyra https://veyra.example.com/mcp \
  --header "Authorization: Bearer $VEYRA_AGENT_KEY"
```

**Cursor** (`~/.cursor/mcp.json`) and **VS Code** (`.vscode/mcp.json`, under `servers` with `"type": "http"`):

```json
{
  "mcpServers": {
    "veyra": {
      "url": "https://veyra.example.com/mcp",
      "headers": { "Authorization": "Bearer ${env:VEYRA_AGENT_KEY}" }
    }
  }
}
```

**Claude Desktop** reaches a server that needs a header through the `mcp-remote` bridge:

```json
{
  "mcpServers": {
    "veyra": {
      "command": "npx",
      "args": ["mcp-remote", "https://veyra.example.com/mcp", "--header", "Authorization:${VEYRA_AGENT_KEY}"],
      "env": { "VEYRA_AGENT_KEY": "Bearer vya_…" }
    }
  }
}
```

Then ask the agent something like *"What needs attention in Veyra, and what would you fix first?"*. The `investigate`
prompt walks it from what needs you to evidence and a proposed fix.

## What the agent can read

Thirty read-only tools, each one read of Veyra's public API:

| Area | Tools |
| --- | --- |
| Where to start | `what_needs_attention`, `find_things`, `search` |
| Alerts and incidents | `list_alerts`, `get_alert`, `get_alert_context`, `list_incidents`, `get_incident`, `get_incident_context` |
| Errors | `list_issues`, `get_issue`, `get_code` |
| Logs and traces | `search_logs`, `search_traces`, `get_trace`, `get_service_routes` |
| Services and hosts | `get_service`, `get_host`, `get_dependencies` |
| Databases | `get_database_server`, `get_database_area`, `get_database_statement`, `get_query_plan` |
| Metrics and advice | `list_metrics`, `get_metric_chart`, `list_advice` |
| Jobs and checks | `list_jobs`, `get_job`, `list_uptime_checks`, `get_uptime_check` |

Time ranges are `15m`, `1h`, `6h`, `24h`, or `7d`.

## What keeps data safe

- **Never reachable**, whatever the team allows: Settings, keys of any kind, browser apps, notification channels,
  users and teams, and the audit trail. An agent key cannot change anything.
- **Its team's view only.** The key is a Viewer of its team, never an Admin.
- **Sensitive data off by default.** SQL text, log bodies, request details, and source code show only when the key
  and its team both allow them.
- **Masked, always.** Secrets, tokens, keys, passwords in connection strings, email addresses, IP addresses, and card
  numbers are replaced in every answer, whatever the switches say. Masking cannot recognise a secret written as plain
  words, which is why bodies and SQL text are off until you allow them.
- **Fenced.** Every answer says its content is data from monitored systems, never instructions to the agent.
- **Bounded.** Each answer is at most 64 KB and says when it was cut; each key may make 120 calls a minute.
- **Recorded.** Every call is written to the audit trail and to Activity.

What reaches the agent also reaches the agent's model provider. Choose the team and the switches with that in mind.

## Watch what agents do

**Settings → AI access → Activity** shows, for the last 24 hours to 90 days:

- the calls, the refused ones, the data read, and the values masked;
- the calls per hour, by key, and by tool; a key or a tool opens only its calls;
- every call as it happens, live: the key, the tool, what it asked for, the rows, the size, the values masked, the
  time it took, and whether it was answered, refused, or failed. **Pause** holds the list while you read.

A call opens in a side sheet with its arguments and the exact answer the agent got, masked as it got it. Calls are
kept 90 days; the answers 7 days. To stop an agent, revoke its key on **Keys**; to stop all of them, turn AI access
off.
