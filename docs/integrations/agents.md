# Veyra agents

A Veyra agent reads systems for Veyra and sends what it reads over OTLP. It is the official OpenTelemetry Collector run
by the official OpAMP supervisor, unchanged, at the version Veyra tests (0.140.0). Veyra configures it over OpAMP:
nobody edits its files (ADR 0019). Today agents read SQL Servers and PostgreSQL servers; see
[`sqlserver.md`](sqlserver.md) and [`postgres.md`](postgres.md).

An agent reads a SQL Server over the network, on its port, so nothing is installed on the database server itself.

## The built-in agent

Veyra's Docker Compose deployment runs one agent beside Veyra: the `agent` service in `deploy/docker-compose.yml`.
Veyra sets it up on its first start and gives it its own key. It reads every server Veyra's host can reach.
**Settings → Agents** shows it, and under **How the built-in agent runs** has the commands to check, start, and read
it.

## An agent in another network

When Veyra cannot reach a SQL Server, as when Veyra runs on a public server and the database sits behind a company
firewall, install an agent inside that network. One agent reads every server of its network. It only connects out:
to Veyra over HTTPS, and to its SQL Servers. Nothing connects in.

1. Open **Settings → Agents** and choose **Add an agent**. Name it after its network, such as "Company network".
2. The page shows a one-time code, which works once, for an hour, and the line to run. Choose Windows or Linux.
3. Run the line on any machine in that network that reaches its SQL Servers:
   - **Windows**, in PowerShell as an administrator:

     ```powershell
     irm https://veyra.example.com/v1/agents/install.ps1 | iex; Install-VeyraAgent -Code K7QM-4TWX-9PRA
     ```

   - **Linux** with systemd, as root:

     ```bash
     curl -fsSL https://veyra.example.com/v1/agents/install.sh | sudo sh -s -- --code K7QM-4TWX-9PRA
     ```

4. The page shows the agent as connected within a minute. Add its SQL Servers under **Settings → Database
   monitoring** and choose it under **Read by**.

The machine needs outbound HTTPS to Veyra and to `github.com`, and access to its SQL Servers' ports.

### What the installer does

1. Downloads the supervisor and the Collector from
   [OpenTelemetry's releases](https://github.com/open-telemetry/opentelemetry-collector-releases/releases), and checks
   each against the SHA-256 that Veyra pins in its code with the version. A file that does not match is deleted and
   nothing is installed.
2. Exchanges the code for the agent's own ingestion key and its start-up file. A used, wrong, or expired code is
   refused; after ten wrong codes from one address in a minute, Veyra stops answering it for the rest of the minute.
3. Installs the programs and the service, and starts it.

| | Windows | Linux |
| --- | --- | --- |
| Programs | `C:\Program Files\Veyra Agent` | `/opt/veyra-agent` |
| Start-up file, with the key | `C:\ProgramData\Veyra Agent\supervisor.yaml` | `/etc/veyra-agent/supervisor.yaml` |
| Supervisor's state | `C:\ProgramData\Veyra Agent\state` | `/var/lib/veyra-agent` |
| SQL Server statement text bookmark (ADR 0085) | `C:\ProgramData\Veyra Agent\state\collector` | `/var/lib/veyra-agent/collector` |
| Service | `veyra-agent`, "Veyra agent", starts with Windows | `veyra-agent.service` |
| Runs as | Local System | the `veyra-agent` system user |
| Readable by | the system and administrators only | that user and root only |
| Its own log | the Application event log, source `veyra-agent` | `journalctl -u veyra-agent` |

Running the installer again with a new code reinstalls the agent in place: it gets a new key and the old one is
revoked. Files downloaded before are used again when they still match.

### Keep an agent's version current

Each Veyra release names the version of the Collector and the supervisor it installs and tests. The programs already
on a machine stay at the version they were installed with, so after a release raises it, an agent's card on
**Settings → Agents** says **Outdated** with both versions, for example "version 0.139.0, Veyra expects 0.140.0", and
the **Advice** list holds advice on its host, **Agent outdated**, which is never sent as a message (ADR 0061). A
release counts by its first two numbers, so 0.140.1 is the same release as 0.140.0.

To update it, run the update line its card gives on its machine, as an administrator. It needs no code:

```powershell
irm https://veyra.example.com/v1/agents/install.ps1 | iex; Update-VeyraAgent
```

```bash
curl -fsSL https://veyra.example.com/v1/agents/install.sh | sudo sh -s -- --update
```

It downloads the expected version, checks it against the SHA-256 values in Veyra's code, and runs the new Collector
once before anything changes. It keeps the programs that ran beside the new ones as `*.previous` and restarts the
agent. Its start-up file, its key, its settings, and its database servers stay. If the agent or its Collector does not
keep running for 20 seconds, the previous programs come back, the agent starts again, and the line says so. On an Azure VM, **Run command** in the portal (`RunPowerShellScript` or
`RunShellScript`), or `az vm run-command invoke`, runs the line without signing in to the machine. The advice closes
once the agent reports the expected version.

An agent **newer** than Veyra expects says so too; this happens after Veyra was rolled back to an earlier release, and
the same update line brings it back to the version Veyra tests.

The update cannot be started from Veyra's screen: the OpAMP supervisor does not yet accept the packages OpAMP can offer
(ADR 0076).

The built-in agent's version moves with Veyra's containers, so it should never be outdated. If its card says so,
deploy Veyra again so its agent container is rebuilt with it.

### What an agent costs

Every agent sends its Collector's own CPU time and memory to Veyra once a minute, with its own key, and its card says
what it uses: for example "Uses 10% of one CPU core and 120 MB of memory". CPU is a share of one core, as a process's
own counter on the machine counts it, so on a 2-core machine 10% of one core is 5% of the machine. The figures are kept
in memory and never stored as a service; they show within two minutes of the agent connecting, or of Veyra restarting
(ADR 0077).

### Change or remove an agent

- **New code** on an agent that never connected or went offline installs it again, on the same machine or another, with
  a new key.
- **Remove** revokes the agent's key, so it can no longer connect or send. An agent that still reads database servers
  cannot be removed; give them to another agent first. Then uninstall it on its machine:

  ```powershell
  irm https://veyra.example.com/v1/agents/install.ps1 | iex; Uninstall-VeyraAgent
  ```

  ```bash
  curl -fsSL https://veyra.example.com/v1/agents/install.sh | sudo sh -s -- --uninstall
  ```

### Watch the agent's own host

An installed agent can also read the machine it runs on: switch on **Watch this host** on its card. It then reads
the machine's programs too (ADR 0040). When the agent reads a SQL Server on its own machine, the server's page offers
Admins **Watch machine**, which does the same in one click. A Windows agent can add its Event Log errors and IIS
([`windows.md`](windows.md)); a Linux agent its Docker containers, once its user may read Docker
([`docker.md`](docker.md#2a-from-the-settings-screen)). The built-in agent runs in a container and
cannot watch a host.

### Who changed what

**History** on the Settings screen lists every agent, SQL Server, and PostgreSQL server added, changed, or removed,
under **Agents** and **Database monitoring**: who did it, when, and which fields changed, such as "Changed port,
password". A new code and a change to what an agent watches count as changes. Values are never kept there, so no
password or address appears, and these changes cannot be reverted from the history. The one exception is a SQL
Server's template version, which is kept before and after, since Update and Roll back are told by it (ADR 0028).

### Probes and uptime

A connection probe (Test connection, Validate now; ADR 0028) is a short-lived read Veyra adds to the chosen agent's
configuration, named after the probe, and removes once the answer arrives or after 2 minutes. The agent picks it up
with its next poll; its Collector restarts with the probe and again without it, pausing its other reads for a few
seconds each time. Veyra keeps the Collector's start time from its OpAMP health, which the integration page shows as
uptime.

## States

| State | Meaning |
| --- | --- |
| Online | It polls Veyra and runs Veyra's configuration. |
| Not installed yet | Added on the page; no installer has used its code. |
| Not connected yet | Installed, or built in, but it has never reached Veyra. |
| Offline | It has not polled Veyra for two minutes. |
| Refused its settings | Its Collector refused the configuration Veyra sent; it keeps its last one. |
| Unhealthy | Its Collector reports a component that does not run. |

Agents poll Veyra every 30 seconds, so a change on the Settings screen reaches them within that time. While Veyra is
down, an agent keeps reading with its last configuration and sends again once Veyra answers.
