# Deployment

How to run Veyra on a Linux server with Docker Compose, behind Caddy with automatic HTTPS. To try it on your own
Windows, macOS, or Linux PC, see [On your own PC](#on-your-own-pc).

Status: Veyra receives logs over OTLP, stores them in PostgreSQL, and shows them on the home and in the Log Explorer.
It has accounts, roles, and ingestion keys (ADR 0008), and sends alerts to webhook and email channels.

```mermaid
flowchart LR
  NET[Internet] -- "443 HTTPS" --> CADDY[caddy<br/>certificates]
  CADDY -- "8080 HTTP" --> VEYRA[veyra<br/>API and UI]
  VEYRA -- "5432" --> PG[(postgres<br/>volume postgres-data)]
```

Caddy tells browsers to keep to HTTPS for the host for a year (`Strict-Transport-Security`), except on `localhost`.
Veyra believes the client address and scheme in `X-Forwarded-For` and `X-Forwarded-Proto` only from loopback and the
private networks, where Caddy reaches it from; a proxy elsewhere is named in `VEYRA_TRUSTED_PROXIES`.

## What you need

- A Linux server with Docker Engine and the Docker Compose plugin.
- A DNS record (A, and AAAA for IPv6) that points your Veyra host name at the server.
- Ports 80 and 443 open to the internet, for HTTPS and for the certificate challenge. Port 22 open to you, for SSH.
  On Hetzner Cloud, set this in the server's firewall as well as on the host.

## First installation

1. Get the code on the server.

   ```bash
   git clone https://github.com/civauva/Veyra.git
   cd Veyra
   ```

2. Create the settings file from the example and fill it in.

   ```bash
   cp deploy/.env.example deploy/.env
   ```

   - `POSTGRES_PASSWORD`: generate one with `openssl rand -hex 32`.
   - `VEYRA_DOMAIN`: your host name, for example `veyra.example.com`.
   - `POSTGRES_SHARED_BUFFERS`: about a quarter of the server's memory, for example `2GB` on an 8 GB server. The
     default, `128MB`, suits a small server; a larger cache answers word and attribute counts about twice as fast.
   - `POSTGRES_WORK_MEM`: memory one sort of a query may use before it spills to disk. The default, `16MB`, lets a
     chart of a few hundred series sort in memory.

   `deploy/.env` holds secrets. Git ignores it. Keep it readable only by you: `chmod 600 deploy/.env`.

3. Build and start Veyra, its built-in agent, PostgreSQL, and Caddy.

   ```bash
   docker compose -f deploy/docker-compose.yml -f deploy/docker-compose.caddy.yml up -d --build
   ```

4. Check that it works. Caddy needs a few seconds for the first certificate.

   ```bash
   curl https://veyra.example.com/healthz
   curl https://veyra.example.com/readyz
   ```

   Both answer `200`. `/healthz` means the process is up. `/readyz` means Veyra can also reach PostgreSQL.

5. Create the first administrator. On its first start, Veyra writes a one-time setup link to its log:

   ```bash
   docker compose -f deploy/docker-compose.yml logs veyra | grep "First-run setup"
   ```

   The link contains a token, valid for 24 hours and for one use. Replace `<your host>` with your domain, open the
   link in a browser, and choose the administrator's email, name, and password. Then sign in.

   A restart before setup issues a new link, and the old one stops working.

## On your own PC

To try Veyra, develop with it, or demo it, run the same containers in Docker Desktop on Windows (WSL 2 backend),
macOS, or Linux. Only that PC can reach it: every port is bound to `127.0.0.1`.

Signing in needs HTTPS there too. On plain `http://localhost:8080` the first-run setup works, but the sign-in screen
then refuses with "Signing in needs HTTPS". Veyra's Caddy serves `https://localhost` with a certificate from its own
local authority, without a domain or the internet. Ports 80 and 443 must be free.

1. Get the code and create the settings file, as in [First installation](#first-installation). In PowerShell,
   `Copy-Item deploy/.env.example deploy/.env`. Set:

   - `POSTGRES_PASSWORD`: any long random text, for example
     `[guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')` in PowerShell.
   - `VEYRA_DOMAIN=localhost`.
   - Only when a port is taken: `VEYRA_HTTP_PORT`, `VEYRA_OTLP_GRPC_PORT`, and `VEYRA_OTLP_HTTP_PORT`, such as
     `8090`, `14317`, and `14318`.

2. Build and start Veyra, its built-in agent, PostgreSQL, and Caddy:

   ```bash
   docker compose -f deploy/docker-compose.yml -f deploy/docker-compose.caddy.yml up -d --build
   ```

3. Check it with `curl.exe -k https://localhost/readyz` (`curl -k` on macOS and Linux), which answers `200`.

4. Find the setup link with `docker compose -f deploy/docker-compose.yml logs veyra`, the line with
   "First-run setup", and open it with `localhost` in place of `<your host>`.

5. The browser warns that the connection is not private, because Caddy signed the certificate. Continue to
   `localhost`, or trust Caddy's root certificate once to stop the warning:

   ```bash
   docker compose -f deploy/docker-compose.yml -f deploy/docker-compose.caddy.yml cp \
     caddy:/data/caddy/pki/authorities/local/root.crt ./caddy-local-root.crt
   ```

   On Windows, `certutil -addstore -f Root caddy-local-root.crt` as an administrator; on macOS, mark it Always Trust
   in Keychain Access. Restart the browser.

6. Create the administrator, then sign in at `https://localhost`. **Settings → Agents** shows the built-in agent
   online within a minute.

On a PC:

- **A database on the PC itself** is `host.docker.internal` on **Settings → Database monitoring**, not
  `localhost`: inside the agent's container, `localhost` is the container.
- **Applications on the PC** send to `http://127.0.0.1:4318` (OTLP/HTTP) or `http://127.0.0.1:4317` (OTLP/gRPC),
  with an ingestion key as anywhere else.
- **Agents in other networks** cannot reach Veyra on a PC, since its ports are bound to `127.0.0.1`.
- **Stop** with `stop`, **start** again with `up -d`, and **upgrade** with `git pull` and `up -d --build`, each with
  both `-f` files. `down` removes the containers and keeps the data; `down -v` deletes the data too.

## Sending telemetry

Create an ingestion key on the **Keys** page (administrators only; the secret is shown once), then point the
OpenTelemetry SDK or Collector at
`https://<your host>`. Senders on the server itself can use `127.0.0.1:4317` (gRPC) or `127.0.0.1:4318` (HTTP). See
[`docs/api/otlp.md`](../api/otlp.md), for .NET [`docs/integrations/dotnet.md`](../integrations/dotnet.md), and for
the host's own CPU, memory, and disks [`docs/integrations/linux.md`](../integrations/linux.md).

SQL Servers and PostgreSQL servers need none of this: add them on **Settings → Database monitoring**. Veyra's
built-in agent, the `agent` container beside Veyra, reads every server Veyra's host can reach. It sets itself up on
Veyra's first start; its key and start-up file live in the `agent-config` volume, and **Settings → Agents** shows
whether it runs. See [`docs/integrations/sqlserver.md`](../integrations/sqlserver.md#from-the-settings-screen) and
[`docs/integrations/postgres.md`](../integrations/postgres.md#from-the-settings-screen).

## Settings

Admins change Veyra's settings on the **Settings** screen: retention and size budgets, the alert rules, the email
server, sign-in and lockout, the look of the app, queue lengths, and a few advanced ones. A change applies at once,
without a restart ([ADR 0017](../adr/0017-settings-in-the-admin-ui.md)).

- **Simple and Advanced.** The Simple view shows the basics: retention, each rule's switch and levels, the email
  server, sign-in, and the look. Advanced adds the rest, such as how rules measure and clear and the queue lengths.
  The search finds every setting in either view. Metrics, Logs, Traces, and Alerts have the same toggle, and the
  choice holds across them: Simple shows the fundamentals, Advanced everything.
- **Look.** The Appearance section sets the default look, Console, Forecast, or City, and whether people may
  pick their own ([ADR 0021](../adr/0021-looks.md), [ADR 0029](../adr/0029-console-remaining-screens.md),
  [ADR 0053](../adr/0053-city-a-variant-of-console.md)). City shows Console's screens under one top bar. An
  installation whose Admin never saved a default look shows Console after the upgrade that made it the default; one
  that saved Forecast keeps it, and so does a person who picked it. With choosing off, everyone sees the default
  look; the look each person picked stays saved for when choosing is on again.
- **Inventory.** Under Advanced, **Hosts are silent after** (5 minutes) and **Services are silent after** (2 hours)
  decide when the Inventory's lists mark something silent: it stays listed, and counts as not online, while its metrics
  are kept ([ADR 0022](../adr/0022-shared-time-live-and-search.md)). The hosts' setting also covers containers and
  database servers. Make the services' longer than the gap between runs of a batch job.
- **First values.** `deploy/.env` gives the first values. A value saved on the screen wins; **Reset** goes back to
  the value from `deploy/.env`, or to Veyra's default when the file sets none. The screen says where each default
  comes from.
- **Review.** Saving shows what each change will do. A change that deletes data, such as a shorter retention, says how
  much, and needs a confirmation.
- **History.** Every change is kept for a year with who saved it, and can be reverted from the history.
- **Export and import.** The saved values can be exported as a JSON file and imported on another installation, with
  the same review. Secrets are never in the file.
- **Secrets.** The SMTP password set on the screen is stored encrypted with the keys in the `veyra-keys` volume and
  is never shown again. Back up that volume with the database (see [Backups](#backups)).
- **Clear all telemetry.** At the end of the Data section, an Admin can delete every log, metric, trace, SQL Server
  activity record, job run, alert, and incident at once, for example after testing. Users, settings, agents,
  monitored servers, ingestion keys, notification channels, code sources, and saved views stay, and monitoring
  carries on from empty: the home, the Overview, and incidents read afresh at once. The Admin types the site's host
  name to confirm. The Data section's history keeps who cleared and when, and so does Veyra's log. It cannot be
  undone, except from a backup.
- **Outside the screen.** The database connection, the ports, and `VEYRA_REMOVE_SECOND_FACTOR` stay in
  `deploy/.env`, because they are needed before the database can be read or when nobody can sign in. The screen's
  System section shows them read-only.

## Alert notifications

Veyra raises an alert when a service logs too many errors and can tell people about it. Administrators add
webhook and email channels on the **Notifications** page and send a test message from there.

- Set Veyra's public address, for example `https://veyra.example.com`, so messages link to the alert: on the
  Settings screen, or as `VEYRA_PUBLIC_URL`.
- For email, set the server and the sender on the Settings screen, under Notifications and email, or as
  `VEYRA_SMTP_HOST` and `VEYRA_SMTP_FROM` with `VEYRA_SMTP_USERNAME` and `VEYRA_SMTP_PASSWORD` if the server needs
  them. The port defaults to 587 with STARTTLS. Webhooks need no settings.

Stored webhook URLs are encrypted with the keys in the `veyra-keys` volume; see [Backups](#backups) and
[ADR 0009](../adr/0009-alert-notifications.md). How
notifications behave, and the JSON a webhook receives, are in
[`docs/architecture/alerting.md`](../architecture/alerting.md#notifications).

## Upgrading

```bash
git pull
docker compose -f deploy/docker-compose.yml -f deploy/docker-compose.caddy.yml up -d --build
```

Veyra applies new database migrations when it starts, before it accepts requests. All pending migrations run in one
transaction: if one fails, nothing changes, Veyra does not start, and its log names the failing script. Take a backup
before upgrading.

The upgrade that adds two-factor sign-in and session records (ADR 0011) signs everyone out once: sessions from before
it carry no session ID and are refused, so people sign in again.

### From your machine to a server with a shared proxy

A server that runs other apps often has one proxy, such as Caddy, that owns ports 80 and 443 for all of them and
reaches each app over a Docker network named `edge`. `scripts/deploy.sh` deploys there over SSH, without building
on the server:

```bash
DEPLOY_HOST=my-server bash scripts/deploy.sh [branch-or-tag]
```

- `DEPLOY_HOST` is an SSH host or alias that signs in without a prompt, as a user in the server's `docker` group.
- The script builds the Veyra and agent images from a clean checkout of the ref (`main` by default), copies them to
  the server, and starts them with `deploy/docker-compose.edge.yml`. That file publishes no ports, puts the Veyra
  container on `edge` as `veyra-web`, and limits every container's memory.
- It writes the proxy's site file, `/opt/edge/sites/veyra.caddy` (`EDGE_SITES` changes the folder), validates the
  proxy's configuration, reloads it, and waits until the site answers over HTTPS. Once, as root on the server:
  `touch /opt/edge/sites/veyra.caddy`, then `chown <user> /opt/edge/sites/veyra.caddy`.
- The site sends the app to `veyra-web:8080`, browsers' telemetry (`/v1/*` with a browser key, and `/browser/v1/*`, ADR 0087) with it, OTLP over HTTP (`/v1/logs`, `/v1/metrics`, `/v1/traces`) to
  `veyra-web:4318`, and OTLP over gRPC (`/opentelemetry.proto.collector.*`) to `veyra-web:4317` as `h2c`, since
  that port speaks HTTP/2 only. Once the site answers, the script sends an export without a key over gRPC and expects
  gRPC's own answer; a proxy that sends gRPC to the web port answers `426 Upgrade Required`, and the script stops
  with exit code 4 (VEY-110).
- The site sends `Strict-Transport-Security`, so browsers keep to HTTPS for the host for a year.
- The server's `.env` lives in `/opt/veyra` (`DEPLOY_DIR`) and never leaves it. On the first run the script puts
  `deploy/.env.example` there and stops; fill it in on the server and run the script again.

On a small server keep `POSTGRES_SHARED_BUFFERS` low, such as `128MB`.

## Backups

The data lives in the `postgres-data` volume. A logical backup:

```bash
docker compose -f deploy/docker-compose.yml exec -T postgres pg_dump --username=veyra --format=custom veyra > veyra.dump
```

Copy backups off the server. Restoring uses `pg_restore` into an empty database.

The `veyra-keys` volume holds the keys that encrypt session cookies, stored webhook URLs, and the secrets of second
factors. Losing it signs everyone out, every webhook channel needs its URL entered again, and everyone with a second
factor sets it up again (an Admin removes the old ones); it holds no telemetry. Back it up with the database.

The keys in it are stored **unencrypted**: ASP.NET Core's Data Protection writes them as plain XML files, and Veyra
does not wrap them with a certificate or a key vault. Anyone who can read the volume, or a backup of it, can forge a
session cookie and decrypt the stored webhook URLs, SMTP and single sign-on secrets, and second factors. Protect them
as you protect the database password:

- Keep the volume readable only by the container's user and root; do not mount it into other containers.
- Keep the server's disk encrypted, and encrypt backups of the volume, or store them where only administrators read.
- Never back up the volume and the database dump to the same place without encryption: together they reveal every
  stored secret.
- After a suspected leak, stop Veyra, delete the volume, and start again: everyone signs in again, and webhook URLs,
  the SMTP and single sign-on secrets, and second factors are entered again.

## Troubleshooting

- **Logs.** `docker compose -f deploy/docker-compose.yml logs -f veyra` shows Veyra's log, including each migration
  it applies.
- **`/readyz` answers `503`.** Veyra runs but cannot reach PostgreSQL. Check `docker compose ps` and the `postgres`
  log.
- **No certificate.** Caddy's log (`logs caddy`) explains why. Usually the DNS record does not point at the server
  yet, or port 80 is blocked.
- **Local access without Caddy.** Veyra also listens on `127.0.0.1:8080` on the server itself, for example for
  `curl http://127.0.0.1:8080/readyz`. Set `VEYRA_HTTP_PORT` if port 8080 is taken. Signing in needs HTTPS, so
  use the public address through Caddy for anything beyond health checks. Over plain HTTP the sign-in screen says
  so.

### An Admin lost phone and recovery codes

If another Admin can sign in, they remove the second factor on the **Users** screen. If it is the only Admin:

1. Set `VEYRA_REMOVE_SECOND_FACTOR` in `deploy/.env` to that Admin's email and restart Veyra. It logs a critical
   security entry when it removes the factor.
2. Sign in with the password alone and set up a new second factor on the **Account** page.
3. Empty `VEYRA_REMOVE_SECOND_FACTOR` again and restart.

Only someone who can change the server's settings can do this, and that person already has full access.

## Personal data

Veyra keeps, per account: email, name, team, role, when it was added, and its changes with who made them. For
sign-in attempts and sessions it also keeps the IP address and the browser's description, for
`VEYRA_SIGN_IN_HISTORY_DAYS` (90 by default); attempts for emails without an account are not stored. Only Admins and
the person see this. Telemetry can carry personal data too; what your applications send is up to them.

## Configuration reference

The variables marked *first value* can be changed later on the Settings screen, where a saved value wins.

| Variable | Used by | Meaning |
| --- | --- | --- |
| `POSTGRES_PASSWORD` | postgres, veyra | Password of the `veyra` database user. Letters and digits only. |
| `POSTGRES_SHARED_BUFFERS` | postgres | PostgreSQL's page cache. Default `128MB`; a quarter of the memory is faster. |
| `POSTGRES_WORK_MEM` | postgres | Memory one sort may use before it spills to disk. Default `16MB`. |
| `VEYRA_DOMAIN` | caddy | Public host name. Caddy obtains its certificate. |
| `VEYRA_HTTP_PORT` | veyra | Port on `127.0.0.1` for local access without Caddy. Default `8080`. |
| `VEYRA_OTLP_GRPC_PORT` | veyra | Port on `127.0.0.1` for OTLP/gRPC from this machine. Default `4317`. |
| `VEYRA_OTLP_HTTP_PORT` | veyra | Port on `127.0.0.1` for OTLP/HTTP from this machine. Default `4318`. |
| `VEYRA_LOG_RETENTION_DAYS` | veyra | *First value.* Days of logs to keep. Default `14`. |
| `VEYRA_INDEXED_LOG_PROPERTIES` | veyra | *First value.* Log properties Veyra indexes on its own from the queries people run, at most 10; `0` means only pinned ones. Default `5`. |
| `VEYRA_MAX_LOG_STORAGE_GB` | veyra | *First value.* Size budget for log storage; the oldest days go first. |
| `VEYRA_METRIC_RETENTION_DAYS` | veyra | *First value.* Days of metric points to keep. Default `30`. |
| `VEYRA_TRACE_RETENTION_DAYS` | veyra | *First value.* Days of traces to keep. Default `7`. |
| `VEYRA_MAX_TRACE_STORAGE_GB` | veyra | *First value.* Size budget for trace storage; the oldest days go first. |
| `VEYRA_DATABASE_RECORD_RETENTION_DAYS` | veyra | *First value.* Days of database plans, deadlocks, events, and setting snapshots to keep. Default `90`. |
| `VEYRA_DATABASE_SESSION_RETENTION_DAYS` | veyra | *First value.* Days of database servers' live sessions to keep. Default `7`. |
| `VEYRA_AUDIT_RETENTION_DAYS` | veyra | *First value.* Days of the audit trail to keep, at least 90 (ADR 0041). Default `365`. |
| `VEYRA_JOB_RUN_RETENTION_DAYS` | veyra | *First value.* Days of job runs, traced and SQL Server Agent, to keep. Default `30`. |
| `VEYRA_SIGN_IN_HISTORY_DAYS` | veyra | *First value.* Days of sign-in attempts and ended sessions to keep. |
| `VEYRA_REMOVE_SECOND_FACTOR` | veyra | Empty. Only for the lost-phone case above. |
| `VEYRA_TRUSTED_PROXIES` | veyra | Networks or addresses, comma-separated, whose `X-Forwarded-For` and `X-Forwarded-Proto` Veyra believes. Empty: loopback and the private networks, where Caddy reaches it from. Name a proxy that reaches Veyra from a public address. |
| `VEYRA_MAX_METRIC_SERIES` | veyra | *First value.* Most metric series accepted. Default `50000`. |
| `VEYRA_PUBLIC_URL` | veyra | *First value.* Public address, for links in alert notifications. |
| `VEYRA_SMTP_HOST` | veyra | *First value.* SMTP server for email channels. Empty: email cannot send. |
| `VEYRA_SMTP_PORT` | veyra | *First value.* Its port. Default `587`. |
| `VEYRA_SMTP_SECURITY` | veyra | *First value.* `Auto` (default), `StartTls`, `SslOnConnect`, or `None`. |
| `VEYRA_SMTP_USERNAME`, `VEYRA_SMTP_PASSWORD` | veyra | *First values.* Sign-in for the SMTP server. The password is a secret. |
| `VEYRA_OIDC_CLIENT_SECRET` | veyra | *First value.* The client secret of Veyra's app registration for single sign-on (VEY-13), if not set on Settings. A secret. |
| `VEYRA_SMTP_FROM` | veyra | *First value.* Sender address, such as `Veyra <veyra@example.com>`. |
| `Veyra__Storage__ConnectionString` | veyra | Set by the Compose file. Override it for another PostgreSQL server. |

The built-in alert rules work without configuration: the error-rate rule, for example, raises a warning from 1 %
errors and a critical alert from 5 %, over five minutes per service. Change them on the Settings screen; what each
setting means is in [`docs/architecture/alerting.md`](../architecture/alerting.md#configuration).
