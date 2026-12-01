# Windows hosts and IIS

A Windows host sends Veyra its CPU, memory, disks, page file, and network, the errors of its System and Application
Event Logs, and, with IIS, every site's requests (ADR 0018). The tested configurations are
[`integrations/windows/collector.yaml`](../../integrations/windows/collector.yaml) and, for IIS,
[`integrations/windows/iis.yaml`](../../integrations/windows/iis.yaml).

Tested with the Collector contrib distribution 0.140.1 on Windows 11, and in CI on a Windows Server runner with IIS.

## From the Settings screen

1. Install a Veyra agent on the host: **Settings → Agents → Add an agent**, then run the one line it gives in
   PowerShell as an administrator (see [`agents.md`](agents.md#an-agent-in-another-network)). The agent runs as the
   Windows service `veyra-agent`.
2. On the agent's card, switch on **Watch this host** and choose the host's environment.
3. Choose what else to read: **Event Log errors** and, when IIS runs on the host, **IIS sites**. Save.

The agent gets its new configuration within half a minute. The host appears under Hosts on the **Metrics** page, its
recent errors on its own page, and each IIS site under Services. The same agent can also read SQL Servers.

## With your own Collector

Install the contrib distribution (`otelcol-contrib`) from the
[Collector releases](https://github.com/open-telemetry/opentelemetry-collector-releases/releases), for example its
`.msi`, which installs the Windows service `otelcol-contrib`. Create an ingestion key on Veyra's **Keys** page, then
set the service's environment and arguments in PowerShell as an administrator:

```powershell
$key = "HKLM:\SYSTEM\CurrentControlSet\Services\otelcol-contrib"
Set-ItemProperty $key Environment -Type MultiString -Value @(
  "VEYRA_OTLP_ENDPOINT=https://veyra.example.com",
  "VEYRA_INGESTION_KEY=vyk_...",
  "VEYRA_ENVIRONMENT=production")
```

Copy both files to `C:\Program Files\OpenTelemetry Collector\`, point the service at them (leave out `iis.yaml`
without IIS), and restart it:

```powershell
sc.exe config otelcol-contrib binPath= "`"C:\Program Files\OpenTelemetry Collector\otelcol-contrib.exe`" --config `"C:\Program Files\OpenTelemetry Collector\collector.yaml`" --config `"C:\Program Files\OpenTelemetry Collector\iis.yaml`""
Restart-Service otelcol-contrib
```

The key is a secret: only administrators can read the service's registry key.

## What it sends

- **Host metrics** (`hostmetrics`, every 30 seconds): `system.cpu.time`, `system.memory.usage`,
  `system.filesystem.usage` per drive, `system.disk.io`, `system.network.io`, and `system.paging.usage`, under
  `host.name` and `deployment.environment.name`. They fill the host's card and page like a Linux host's, and the
  disk-space and disk-filling rules watch its drives. A volume without a drive letter or folder, such as a recovery
  partition, is left out.
- **Programs** (`hostmetrics/programs`, every minute): each program's processes added up under its executable name
  as `program.memory.usage`, `program.cpu.time`, and `program.count` (ADR 0040). Programs under 30 MiB are left out;
  no process ID or command line leaves the machine. The host's page lists the programs by memory.
- **Event Log errors** (`windowseventlog`): new events of the System and Application logs at Error and Critical;
  warnings and information stay on the host. Windows hands over only those, through a query per log, so the agent
  never reads the thousands of milder events a busy host writes (VEY-130). Each is a log of the host, its text the
  event's message, with
  `windows.event.id`, `windows.event.provider`, and `windows.event.channel`. An event whose provider's message files
  are gone, such as an uninstalled driver's, reads `Event 7023 from Service Control Manager`; the Collector logs an
  error about it, which is harmless.
- **IIS sites** (`iis.yaml`): every request in a site's W3C log becomes a log of that site's service, named after its
  log folder, such as `W3SVC1` for the Default Web Site (IIS Manager lists each site's ID). Status 5xx is an error and
  4xx a warning, so the error-rate rule watches each site. Each carries `http.request.method`, `url.path`,
  `http.response.status_code`, `client.address`, and `iis.time_taken_ms`, and, where the site logs the bytes sent and
  received (`sc-bytes`, `cs-bytes`), `http.response.body.size` and `http.request.body.size`. IIS must log in the W3C
  format with its default fields, with or without the bytes, as it does unless changed; it writes its log about once
  a minute, so requests arrive that late. The
  `iis` receiver adds IIS's own figures to the host: requests, connections, queues, and application pool state per
  site.
- **Watched services** (`services.yaml`): the Service Control Manager's changes of services, events 7036, 7031, and
  7034, read from the start of the System log, for the Windows service checks of
  [Uptime checks](../guides/uptime-checks.md) (ADR 0049). Veyra adds this part to an agent's configuration by itself once a check watches a service on its host;
  with your own Collector, add `--config services.yaml`. These events go to the checks, not to the logs.

### Which IIS logs are read

IIS never deletes its logs, so a site keeps one file a day for years. The agent reads only the **two newest files of
each site**: one to follow today's requests, and the day before for lines IIS writes into it after midnight, from its
buffer. The others are listed but never opened, so a site's history costs nothing (VEY-142).

- **Which files:** `*.log` in each `W3SVC<site ID>` folder under the log directory. "Newest" goes by the last number in
  the file's path, as IIS names its logs: `u_ex261201.log` for a day, `u_extend10.log` for the tenth file by size. A
  folder without its site's number, such as a bare `W3SVC`, is not read.
- **How often:** every 2 seconds.
- **Where a file starts:** where IIS is when the agent starts. Lines written while the agent is stopped or restarting,
  including after a settings change, are not read.
- **After a coarser rollover:** a site switched from daily to monthly files leaves daily files with larger numbers
  than the new monthly one, which then is never among the two newest. Move the old logs out of the site's folder after
  such a change.

## Check it

Within a minute the host appears under Hosts on the **Metrics** page. The same check as CI runs the Collector on this
machine for 45 seconds and checks what it would send, without IIS against a sample W3C log. A test site, `W3SVC90`, with
an old daily log and a new day's file written while the Collector runs, checks that only each site's two newest files
are read. It needs Node.js:

```powershell
powershell -ExecutionPolicy Bypass -File integrations\windows\test\run.ps1 -Collector C:\otelcol\otelcol-contrib.exe
```
