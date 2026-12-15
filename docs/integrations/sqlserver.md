# SQL Server

The OpenTelemetry Collector watches a SQL Server instance with its `sqlserver` and `sqlquery` receivers and sends
requests, waits, blocking, deadlocks, file I/O, database sizes, backup ages, SQL Agent jobs, and the queries running
now to Veyra over OTLP. Veyra shows the server as a database block with its own screen, and its built-in rules raise
alerts for blocking, deadlocks, long queries, missing backups, and failed jobs (ADR 0018). The tested configuration
is [`integrations/sqlserver/collector.yaml`](../../integrations/sqlserver/collector.yaml).

Tested with SQL Server 2019, 2022, and 2025 on Linux, and the Collector contrib distribution 0.140.0. CI runs the
check in [`integrations/sqlserver/test/`](../../integrations/sqlserver/test/run.sh) against each version on every
push.

There are two ways to set it up. **From the Settings screen** is the usual one: Veyra's built-in agent reads the
server, and nothing is edited by hand. **With your own Collector** is for people who already run one.

## From the Settings screen

When Veyra runs with its Docker Compose deployment, a second container beside it is Veyra's built-in agent: the
official Collector and its OpAMP supervisor, which Veyra sets up and configures by itself (ADR 0019). It reads every
SQL Server that Veyra's host can reach.

1. Open **Settings → Database monitoring**. Its top line says which agent reads the servers and whether it runs; when
   the agent has not started or needs attention, it says so there, before anything is added. Choose **Add SQL Server**.
2. **Where it is.** Give the server its name in Veyra, such as `sql-prod-01`; its history and alerts are filed under
   it, so keep it once chosen. Enter its address and port, and its environment.
3. **The login Veyra uses.** The page makes a strong password and writes the script that creates the login with
   exactly the grants of step 1 below, with the login and password as entered. Copy it and run it once in SQL Server
   Management Studio as an administrator; only an administrator of the server can. Using a login of your own, type
   its password instead. The script can run again: an existing login keeps its grants and takes the password.
4. **Encryption.** *Required* checks the server's certificate against what the agent trusts. *Trust its certificate*
   accepts SQL Server's own self-signed one. *Off* encrypts only the login; use it only on a private network.
5. **Save and start watching.** The agent gets the new settings within half a minute. The panel then follows what it
   finds, line by line: reached the server, encrypted the connection, logged in, read every figure.

**Changing a server.** Its stored password is never shown back. The panel offers the grants alone, with **Copy**: the
script without the login and its password, which gives an existing login every grant it lacks and changes nothing
else. Bring a login up to date with it after *A grant is missing*. **Give the login a new password** shows the whole
script instead, with the new password: it changes the password of the login that exists, or creates it if it is gone.

Each server on the page says how it stands, in words: *Receiving*, *Waiting for first data*, *Login failed*, *Not
reachable*, *Certificate refused*, *A grant is missing*, or a problem with the agent itself, each with what to do. The
reasons come from the agent's own logs, which it sends to Veyra like any telemetry.

The password is stored encrypted with Veyra's Data Protection keys and never shown again. Veyra sends it only to the
agent that reads that server, which keeps its configuration in a file only its own user can read. **Settings →
Agents** shows the agent: its version, when it last reported, and how many servers it reads. Under **How the
built-in agent runs** it has the commands to check, start, and read the agent on Veyra's server; it opens by itself
when the agent is not running.

For SQL Servers the built-in agent cannot reach, such as those behind a company firewall while Veyra runs elsewhere,
add an agent for their network under **Settings → Agents** and install it there with one line; see
[`agents.md`](agents.md#an-agent-in-another-network). Then choose it under **Read by**.

### Named instances

A server may name an instance, such as `sql01.corp.local\REPORTS`: type it so in the address, or give the instance on
its own (ADR 0028). The agent then asks the SQL Server Browser on the server for the instance's port instead of using
one, so **UDP 1434** must be open from the agent to the server, and the SQL Server Browser service must run there. An
instance on a fixed port can instead be added by its port, without the instance's name.

### Windows authentication

Besides a SQL login and its password, the agent can sign in with Windows authentication:

- **Windows (NTLM)**: a domain login, written `DOMAIN\name`, and its password, from an agent on any system. On Linux
  the agent uses NTLM; on Windows it signs in with those credentials through Windows itself. Grant the domain login
  what step 1 below grants, with `CREATE LOGIN [DOMAIN\name] FROM WINDOWS` in place of the SQL login.
- **Windows (integrated)**: the account the agent's service runs as, with no login or password in Veyra. Only for an
  agent on Windows, and only once it has reported its operating system. Run the agent's service as a domain account,
  or as the machine account (`DOMAIN\MACHINE$`), and grant that account the same permissions.

Azure SQL Managed Instance and Azure SQL Database sign in with SQL authentication.

### Modules and intervals

The template's reads come in modules, each switched on or off and timed per server (ADR 0028):

| Module | Reads | Default | Choices |
| --- | --- | --- | --- |
| Core | the `sqlserver` receiver, the minute's queries (sizes, backup age, jobs' last runs, the longest request, each statement's time), the server | 15 s | 10 s, 15 s, 30 s, 1 min |
| Activity and blocking | the live view's sessions | 30 s | 10 s, 15 s, 30 s, 1 min |
| Queries | execution plans and Query Store | 15 min | 5 min, 15 min, 1 h |
| Storage | databases, files, volumes, the log, integrity | 5 min | 1 min, 5 min, 15 min, 1 h |
| Backups | every backup msdb records | 5 min | 1 min, 5 min, 15 min, 1 h |
| Jobs | SQL Agent jobs, runs, and steps | 1 min | 30 s, 1 min, 5 min, 15 min |
| Events | deadlocks and errors from system_health | 1 min | 30 s, 1 min, 5 min, 15 min |
| Configuration | server and database settings | 1 h | 15 min, 1 h |
| Indexes | index usage, missing indexes, fragmentation | 1 h | 15 min, 1 h |

- **Core cannot be switched off.** The login's permissions are read every 5 minutes even with Storage off, so every
  screen can still say why it is empty.
- **One interval per module.** A module's other receivers keep their ratio to its first: Core at 30 seconds reads the
  `sqlserver` receiver every 30 seconds and the minute's queries every 2 minutes. Each statement's time stays in Core,
  since the integration page's active checks and the top queries need it every minute.
- **The live view every 30 seconds.** Until template 0.3.0 the live view was read every 10 seconds. For a server
  where blocking comes and goes within seconds, choose 10 seconds for Activity and blocking; the Live tab still asks
  every 10 seconds, so it shows each read soon after it arrives.
- **At the defaults,** the agent reads exactly as the template says. A switched-off module's tabs say Veyra cannot read
  them, as for a missing permission.

### What each read costs

What the agent costs the server, measured with `integrations/sqlserver/test/measure.sh` (VEY-96). The test server was
SQL Server 2022 CU14 in a container. An application sent the same few statements with their values written into the
SQL, about 100 a second, so the plan cache held about 20,000 statements. The `system_health` event file was 44 MB. The
figures are SQL Server's own CPU time of the agent's statements, which are marked `veyra-agent`; the integration page
shows the same for each server under its checks. 0.2.1 reads what 0.2.0 does, with one more column in the events
read, so it costs the same.

| Module | One read | An hour at the default | 0.2.0, an hour |
| --- | --- | --- | --- |
| Core | 47 ms for the `sqlserver` receiver; 49 ms and 34 logical reads for the statements; 65 ms for their text; under 5 ms for each other read | 19 s | 20 s |
| Activity and blocking | 10 ms | 1.3 s at 30 s; 3.8 s at 10 s | 3 s |
| Queries | 100 ms and 37,000 logical reads for the plans; 26 ms and 600 for Query Store | 0.5 s | the same reads |
| Storage | 13 ms for all its reads | 0.2 s | the same reads |
| Backups | under 1 ms | under 0.1 s | the same read |
| Jobs | under 1 ms | under 0.1 s | the same reads |
| Events | 70 ms; 12 s for the first read after the Collector starts | 4 s, and 12 s at each start | 650 s |
| Configuration | 2 ms | under 0.1 s | the same read |
| Indexes | 20 ms and 4,900 logical reads, for two small databases | under 0.1 s | failed |

- **The whole agent** takes about 25 seconds of CPU an hour on this server, under 1% of one core. 0.2.0 took about 11
  minutes, about 18% of one core, almost all of it in the events read: it read the whole event file twice a minute.
- **What makes a read dearer.** The statements and plans grow with the plan cache, the live view with the number of
  busy sessions, the events read's first read with the size of the `system_health` file, Storage and Indexes with the
  number of databases and indexes. Every other read stays about the same on any server.
- **The first events read.** After the Collector starts, and so after every change of the agent's configuration,
  such as Test connection, the events read reads the current file once, which on a large file takes seconds of CPU.
  Every read after it reads only what is new.
- **For a busy production server** every module can stay on at its default. Activity at 10 seconds costs about three
  times as much as at 30, still a few seconds an hour.

### The Add a SQL Server wizard

The Console look's **Integrations → Add a SQL Server** asks in this order (VEY-129):

1. **Where:** the address, the port or the named instance, the kind of SQL Server, encryption, the agent that reads it
   (**Read by**), and the environment.
2. **Login:** how the agent signs in, the login, and its password, made there or typed. Right below them is the
   script that creates exactly that login with exactly that password, with **Copy**: run it once as an administrator,
   then choose **I ran it, test the connection**. The test signs in with the login, so it comes after the script; a
   *Login failed* then means the script was not run or the password differs, and the script is shown again with it.
   Windows logins are created `FROM WINDOWS`; the agent's own account is the machine's, `DOMAINMACHINE# SQL Server

The OpenTelemetry Collector watches a SQL Server instance with its `sqlserver` and `sqlquery` receivers and sends
requests, waits, blocking, deadlocks, file I/O, database sizes, backup ages, SQL Agent jobs, and the queries running
now to Veyra over OTLP. Veyra shows the server as a database block with its own screen, and its built-in rules raise
alerts for blocking, deadlocks, long queries, missing backups, and failed jobs (ADR 0018). The tested configuration
is [`integrations/sqlserver/collector.yaml`](../../integrations/sqlserver/collector.yaml).

Tested with SQL Server 2019, 2022, and 2025 on Linux, and the Collector contrib distribution 0.140.0. CI runs the
check in [`integrations/sqlserver/test/`](../../integrations/sqlserver/test/run.sh) against each version on every
push.

There are two ways to set it up. **From the Settings screen** is the usual one: Veyra's built-in agent reads the
server, and nothing is edited by hand. **With your own Collector** is for people who already run one.

## From the Settings screen

When Veyra runs with its Docker Compose deployment, a second container beside it is Veyra's built-in agent: the
official Collector and its OpAMP supervisor, which Veyra sets up and configures by itself (ADR 0019). It reads every
SQL Server that Veyra's host can reach.

1. Open **Settings → Database monitoring**. Its top line says which agent reads the servers and whether it runs; when
   the agent has not started or needs attention, it says so there, before anything is added. Choose **Add SQL Server**.
2. **Where it is.** Give the server its name in Veyra, such as `sql-prod-01`; its history and alerts are filed under
   it, so keep it once chosen. Enter its address and port, and its environment.
3. **The login Veyra uses.** The page makes a strong password and writes the script that creates the login with
   exactly the grants of step 1 below, with the login and password as entered. Copy it and run it once in SQL Server
   Management Studio as an administrator; only an administrator of the server can. Using a login of your own, type
   its password instead. The script can run again: an existing login keeps its grants and takes the password.
4. **Encryption.** *Required* checks the server's certificate against what the agent trusts. *Trust its certificate*
   accepts SQL Server's own self-signed one. *Off* encrypts only the login; use it only on a private network.
5. **Save and start watching.** The agent gets the new settings within half a minute. The panel then follows what it
   finds, line by line: reached the server, encrypted the connection, logged in, read every figure.

**Changing a server.** Its stored password is never shown back. The panel offers the grants alone, with **Copy**: the
script without the login and its password, which gives an existing login every grant it lacks and changes nothing
else. Bring a login up to date with it after *A grant is missing*. **Give the login a new password** shows the whole
script instead, with the new password: it changes the password of the login that exists, or creates it if it is gone.

Each server on the page says how it stands, in words: *Receiving*, *Waiting for first data*, *Login failed*, *Not
reachable*, *Certificate refused*, *A grant is missing*, or a problem with the agent itself, each with what to do. The
reasons come from the agent's own logs, which it sends to Veyra like any telemetry.

The password is stored encrypted with Veyra's Data Protection keys and never shown again. Veyra sends it only to the
agent that reads that server, which keeps its configuration in a file only its own user can read. **Settings →
Agents** shows the agent: its version, when it last reported, and how many servers it reads. Under **How the
built-in agent runs** it has the commands to check, start, and read the agent on Veyra's server; it opens by itself
when the agent is not running.

For SQL Servers the built-in agent cannot reach, such as those behind a company firewall while Veyra runs elsewhere,
add an agent for their network under **Settings → Agents** and install it there with one line; see
[`agents.md`](agents.md#an-agent-in-another-network). Then choose it under **Read by**.

### Named instances

A server may name an instance, such as `sql01.corp.local\REPORTS`: type it so in the address, or give the instance on
its own (ADR 0028). The agent then asks the SQL Server Browser on the server for the instance's port instead of using
one, so **UDP 1434** must be open from the agent to the server, and the SQL Server Browser service must run there. An
instance on a fixed port can instead be added by its port, without the instance's name.

### Windows authentication

Besides a SQL login and its password, the agent can sign in with Windows authentication:

- **Windows (NTLM)**: a domain login, written `DOMAIN\name`, and its password, from an agent on any system. On Linux
  the agent uses NTLM; on Windows it signs in with those credentials through Windows itself. Grant the domain login
  what step 1 below grants, with `CREATE LOGIN [DOMAIN\name] FROM WINDOWS` in place of the SQL login.
- **Windows (integrated)**: the account the agent's service runs as, with no login or password in Veyra. Only for an
  agent on Windows, and only once it has reported its operating system. Run the agent's service as a domain account,
  or as the machine account (`DOMAIN\MACHINE$`), and grant that account the same permissions.

Azure SQL Managed Instance and Azure SQL Database sign in with SQL authentication.

### Modules and intervals

The template's reads come in modules, each switched on or off and timed per server (ADR 0028):

| Module | Reads | Default | Choices |
| --- | --- | --- | --- |
| Core | the `sqlserver` receiver, the minute's queries (sizes, backup age, jobs' last runs, the longest request, each statement's time), the server | 15 s | 10 s, 15 s, 30 s, 1 min |
| Activity and blocking | the live view's sessions | 30 s | 10 s, 15 s, 30 s, 1 min |
| Queries | execution plans and Query Store | 15 min | 5 min, 15 min, 1 h |
| Storage | databases, files, volumes, the log, integrity | 5 min | 1 min, 5 min, 15 min, 1 h |
| Backups | every backup msdb records | 5 min | 1 min, 5 min, 15 min, 1 h |
| Jobs | SQL Agent jobs, runs, and steps | 1 min | 30 s, 1 min, 5 min, 15 min |
| Events | deadlocks and errors from system_health | 1 min | 30 s, 1 min, 5 min, 15 min |
| Configuration | server and database settings | 1 h | 15 min, 1 h |
| Indexes | index usage, missing indexes, fragmentation | 1 h | 15 min, 1 h |

- **Core cannot be switched off.** The login's permissions are read every 5 minutes even with Storage off, so every
  screen can still say why it is empty.
- **One interval per module.** A module's other receivers keep their ratio to its first: Core at 30 seconds reads the
  `sqlserver` receiver every 30 seconds and the minute's queries every 2 minutes. Each statement's time stays in Core,
  since the integration page's active checks and the top queries need it every minute.
- **The live view every 30 seconds.** Until template 0.3.0 the live view was read every 10 seconds. For a server
  where blocking comes and goes within seconds, choose 10 seconds for Activity and blocking; the Live tab still asks
  every 10 seconds, so it shows each read soon after it arrives.
- **At the defaults,** the agent reads exactly as the template says. A switched-off module's tabs say Veyra cannot read
  them, as for a missing permission.

### What each read costs

What the agent costs the server, measured with `integrations/sqlserver/test/measure.sh` (VEY-96). The test server was
SQL Server 2022 CU14 in a container. An application sent the same few statements with their values written into the
SQL, about 100 a second, so the plan cache held about 20,000 statements. The `system_health` event file was 44 MB. The
figures are SQL Server's own CPU time of the agent's statements, which are marked `veyra-agent`; the integration page
shows the same for each server under its checks. 0.2.1 reads what 0.2.0 does, with one more column in the events
read, so it costs the same.

| Module | One read | An hour at the default | 0.2.0, an hour |
| --- | --- | --- | --- |
| Core | 47 ms for the `sqlserver` receiver; 49 ms and 34 logical reads for the statements; 65 ms for their text; under 5 ms for each other read | 19 s | 20 s |
| Activity and blocking | 10 ms | 1.3 s at 30 s; 3.8 s at 10 s | 3 s |
| Queries | 100 ms and 37,000 logical reads for the plans; 26 ms and 600 for Query Store | 0.5 s | the same reads |
| Storage | 13 ms for all its reads | 0.2 s | the same reads |
| Backups | under 1 ms | under 0.1 s | the same read |
| Jobs | under 1 ms | under 0.1 s | the same reads |
| Events | 70 ms; 12 s for the first read after the Collector starts | 4 s, and 12 s at each start | 650 s |
| Configuration | 2 ms | under 0.1 s | the same read |
| Indexes | 20 ms and 4,900 logical reads, for two small databases | under 0.1 s | failed |

- **The whole agent** takes about 25 seconds of CPU an hour on this server, under 1% of one core. 0.2.0 took about 11
  minutes, about 18% of one core, almost all of it in the events read: it read the whole event file twice a minute.
- **What makes a read dearer.** The statements and plans grow with the plan cache, the live view with the number of
  busy sessions, the events read's first read with the size of the `system_health` file, Storage and Indexes with the
  number of databases and indexes. Every other read stays about the same on any server.
- **The first events read.** After the Collector starts, and so after every change of the agent's configuration,
  such as Test connection, the events read reads the current file once, which on a large file takes seconds of CPU.
  Every read after it reads only what is new.
- **For a busy production server** every module can stay on at its default. Activity at 10 seconds costs about three
  times as much as at 30, still a few seconds an hour.

. An Azure SQL
   Database gets a contained user in its database instead of a login.
3. **Modules**, **Validation**, and **Installation**, as below.

Every script, in the wizard and on Settings, can run again without failing (`IF NOT EXISTS`), so a retry after a typo
does not meet "login already exists".

### Test connection and Validate now

The setup wizard's **Test connection** and the integration page's **Validate now** ask the agent itself (ADR 0028):
Veyra adds a one-off read to the agent's configuration, the agent answers with the server's version, edition,
platform, databases, and the permissions the login lacks, and Veyra removes the read again. It takes 30 to 60
seconds, and fails after 2 minutes without an answer. The agent's Collector applies its configuration twice, which
pauses its other reads for a few seconds each time; the wizard says so before it tests. The password of a test is
encrypted while it runs and deleted when it finishes.

### Template versions, Update, and Roll back

The template carries its version in its header, such as `# veyra-template: sqlserver 0.3.3`, with the Collector it is
tested with and the oldest SQL Server it reads. Veyra ships the current version and the one before it
(`integrations/sqlserver/collector.0.3.2.yaml`). A new server takes the current version. A server still on a version
Veyra no longer ships, 0.3.1 or older, reads with 0.3.2.

0.3.3 reads the error watch (ADR 0083): whether the `veyra_errors` session runs, and once a minute the errors 825 and
833 it kept, as events like those of `system_health`. A server rolled back to 0.3.2 reads neither, and its Coverage
says the error watch is not set up.

0.3.2 sends the plans without the values they were compiled with (VEY-126): each `ParameterCompiledValue` and
`ParameterRuntimeValue` reads `(removed)`. The reads are the same as 0.3.1's. A server rolled back to 0.3.1 sends the
values again.

0.3.1 fixes the indexes read (VEY-108). On a database with a multi-statement table-valued function, SQL Server
refused the read (Msg 5238): `sys.indexes` lists the function's table, which the index usage functions do not
take. The read now reads only tables and indexed views. It also gathers its rows before it sends any, so an error
reaches Veyra and shows under the server's checks. Before, the Collector dropped an error that came once the rows had
begun, and the Indexes tab stayed empty without saying why.

0.3.0 reads less of a busy server (VEY-96; see [What each read costs](#what-each-read-costs)):

- Each statement's statistics pick the busiest 100 from `sys.dm_exec_query_stats` alone, and only those are looked
  up for their text and database. The text comes once, as a record of its own, instead of on every metric point.
- Deadlocks and events are one read a minute, which reads only what `system_health` wrote since the last read.
- The live view is read every 30 seconds by default instead of every 10.
- Every read gives way to the server's own work: it takes no shared locks, waits at most five seconds for any lock,
  and is the one SQL Server ends in a deadlock. A metrics read still running at its timeout is ended.
- The security records of the agent's own sessions are marked as in 0.2.1.
- The indexes read works on a server with databases of its own, including databases whose collation differs from
  the server's (VEY-102). Before 0.3.0 it failed there with a syntax error, so the Indexes tab stayed empty.

A server rolled back to 0.3.0 reads as before, at the intervals its modules are set to.

On the integration page, **Update** moves a server to the current version and **Roll back** to the previous one. The
agent reads with it from its next poll, and the change is recorded in the settings history with both versions. Agent
binaries do not change: they stay pinned to Veyra's release (ADR 0019). A server on a version Veyra no longer ships
is read with the previous one.

## Azure SQL Managed Instance and Azure SQL Database

Under **Kind**, the form also takes an Azure SQL Managed Instance or an Azure SQL Database (ADR 0020, VEY-57). The
agent then reads only what that platform has, and the SQL Server screen says what it leaves out.

- **Managed Instance** is read like SQL Server, with the same login script. Azure takes its backups and runs its
  storage, host, and cluster, so Veyra leaves out backups, volumes, log shipping, cluster nodes, and replicas; the
  Databases and Server tabs say so.
- **Azure SQL Database** is one database, read one at a time: name it under **Database**. Its login is a contained
  user, created in that database with `VIEW DATABASE STATE` and `VIEW DEFINITION`; the form writes the script, to run
  in the database as its administrator. Azure SQL Database has no SQL Server Agent, msdb, system_health, or
  server-wide views, so the Waits, Jobs, Events, and Server tabs are left out, with the reason under the tabs. The
  agent reads instead the database's share of its service tier (`sys.dm_db_resource_stats`) and its size
  (`integrations/sqlserver/azure-sql-database.yaml`).
- **Deadlocks on Azure SQL Database** are recorded only by a database-scoped Extended Events session. The same script
  creates `veyra_deadlocks`, which the agent reads like `system_health`.

Both are built and tested against the agent's configuration, not yet against live Azure instances.

## With your own Collector

### 1. Create a monitoring login

The Collector needs to read server state and SQL Agent's history in `msdb`, and nothing else. Run this as an
administrator, with a strong password of your own:

```sql
CREATE LOGIN veyra_monitor WITH PASSWORD = '<a strong password>';
GRANT VIEW SERVER STATE TO veyra_monitor;
GRANT VIEW ANY DEFINITION TO veyra_monitor;
GRANT CONNECT ANY DATABASE TO veyra_monitor;
GO

USE msdb;
CREATE USER veyra_monitor FOR LOGIN veyra_monitor;
GRANT SELECT ON dbo.backupset TO veyra_monitor;
GRANT SELECT ON dbo.sysjobs TO veyra_monitor;
GRANT SELECT ON dbo.sysjobhistory TO veyra_monitor;
GRANT EXECUTE ON dbo.agent_datetime TO veyra_monitor;
GRANT SELECT ON dbo.backupmediafamily TO veyra_monitor;
GRANT SELECT ON dbo.sysjobsteps TO veyra_monitor;
GRANT SELECT ON dbo.sysjobactivity TO veyra_monitor;
GRANT SELECT ON dbo.sysjobschedules TO veyra_monitor;
GRANT SELECT ON dbo.sysschedules TO veyra_monitor;
GRANT SELECT ON dbo.suspect_pages TO veyra_monitor;
GRANT SELECT ON dbo.log_shipping_monitor_primary TO veyra_monitor;
GRANT SELECT ON dbo.log_shipping_monitor_secondary TO veyra_monitor;
GO

-- The error watch: errors 825 and 833 about the disks, which SQL Server writes only to its error log.
USE master;
IF NOT EXISTS (SELECT 1 FROM sys.server_event_sessions WHERE name = N'veyra_errors')
  CREATE EVENT SESSION [veyra_errors] ON SERVER ADD EVENT sqlserver.error_reported (WHERE ([error_number] = (825) OR [error_number] = (833))) ADD TARGET package0.ring_buffer (SET max_memory = 1024) WITH (STARTUP_STATE = ON);
IF NOT EXISTS (SELECT 1 FROM sys.dm_xe_sessions WHERE name = N'veyra_errors')
  ALTER EVENT SESSION [veyra_errors] ON SERVER STATE = START;
GO
```

- `VIEW SERVER STATE` reads performance counters, waits, and running requests.
- `VIEW ANY DEFINITION` reads the size of every database's files.
- `CONNECT ANY DATABASE` lets the login into every database, present and future, to read Query Store, file space,
  and index names there (ADR 0020). It grants nothing inside the databases: no data of any table is readable.
- The `msdb` grants read backups and their destinations, damaged pages, SQL Agent jobs with their steps, schedules,
  and runs, and log shipping's state. A login created before ADR 0020 keeps working; run the new lines to add them.
- The **error watch** (ADR 0083) is a small Extended Events session, `veyra_errors`, that keeps only errors 825 (a
  read that succeeded after retries) and 833 (an I/O that took longer than 15 seconds) in 1 MB of memory and starts
  with the server. They warn of a failing disk before error 823 or 824 does. It is the one object the script creates;
  running the script again leaves it as it is and starts it if it was stopped. Without it, the server's Coverage says
  **Error watch · Not set up**. Azure SQL Database has no server sessions, so it is left out there.

The login can see query text, which may hold values from your applications. Treat Veyra's access like any other
reader of the server.

### 2. Create a key

Create an ingestion key on Veyra's **Keys** page, limited to the server's environment if you like. The secret is
shown once.

### 3. Choose the server's name

`SQLSERVER_NAME` is the name Veyra shows for the server, for example `sql-prod-01`. Veyra files the server's history
and alerts under it, so keep it once chosen. One Collector watches one server; run one per server, each with its own
name.

### 4. Encryption and the certificate

The configuration asks for an encrypted connection (`SQLSERVER_ENCRYPT=true`) and checks the server's certificate.

- **A certificate from your CA.** Nothing more to do; the Collector trusts what the machine trusts.
- **SQL Server's own self-signed certificate.** Set `SQLSERVER_TRUST_CERT=true`, which accepts the certificate
  without checking it. SQL Server's generated certificate also has a negative serial number, which the Collector
  refuses unless its environment has `GODEBUG=x509negativeserial=1`. Installing a proper certificate is better than
  either.
- `SQLSERVER_ENCRYPT=disable` turns encryption off. Use it only on a private network.

### 5a. Run the Collector on Windows, next to SQL Server

Install the contrib distribution (`otelcol-contrib`) from the
[Collector releases](https://github.com/open-telemetry/opentelemetry-collector-releases/releases) as a Windows
service, copy the configuration to its folder, and set the settings as system environment variables, from an
administrator PowerShell:

```powershell
Copy-Item integrations\sqlserver\collector.yaml "C:\Program Files\OpenTelemetry Collector\config.yaml"
[Environment]::SetEnvironmentVariable("VEYRA_OTLP_ENDPOINT", "https://veyra.example.com", "Machine")
[Environment]::SetEnvironmentVariable("VEYRA_INGESTION_KEY", "vyk_...", "Machine")
[Environment]::SetEnvironmentVariable("VEYRA_ENVIRONMENT", "production", "Machine")
[Environment]::SetEnvironmentVariable("SQLSERVER_NAME", "sql-prod-01", "Machine")
[Environment]::SetEnvironmentVariable("SQLSERVER_HOST", "127.0.0.1", "Machine")
[Environment]::SetEnvironmentVariable("SQLSERVER_PORT", "1433", "Machine")
[Environment]::SetEnvironmentVariable("SQLSERVER_USER", "veyra_monitor", "Machine")
[Environment]::SetEnvironmentVariable("SQLSERVER_PASSWORD", "...", "Machine")
Restart-Service otelcol-contrib
```

The key and the password are secrets: only administrators can read machine environment variables, but anyone who
can should be trusted with them.

### 5b. Or run it in a container

```bash
docker run -d --name veyra-sqlserver --restart unless-stopped \
  -v "$PWD/integrations/sqlserver/collector.yaml:/etc/otelcol-contrib/config.yaml:ro" \
  -e VEYRA_OTLP_ENDPOINT=https://veyra.example.com \
  -e VEYRA_ENVIRONMENT=production \
  -e SQLSERVER_NAME=sql-prod-01 \
  -e SQLSERVER_HOST=sql-prod-01.corp.local \
  -e SQLSERVER_PORT=1433 \
  -e SQLSERVER_USER=veyra_monitor \
  --env-file /etc/veyra-sqlserver.env \
  otel/opentelemetry-collector-contrib:0.140.0
```

`/etc/veyra-sqlserver.env` holds `VEYRA_INGESTION_KEY=vyk_...` and `SQLSERVER_PASSWORD=...`, so the secrets stay
out of the shell history. Keep it readable by root only (`chmod 600`).

A password with characters such as `@ : / ? # & %` must be URL-encoded in `SQLSERVER_PASSWORD`, because it becomes
part of a connection string; `p@ss` becomes `p%40ss`.

## What it sends

| Veyra shows | Metric or event | Every |
| --- | --- | --- |
| Batch requests per second | `sqlserver.batch.request.rate` | 15 s |
| Connections | `sqlserver.user.connection.count` | 15 s |
| Blocked sessions | `sqlserver.processes.blocked` | 15 s |
| Deadlocks | `sqlserver.deadlock.rate` | 15 s |
| Page life expectancy | `sqlserver.page.life_expectancy` | 15 s |
| Waits by category | `sqlserver.os.wait.duration` | 15 s |
| File I/O and latency per database | `sqlserver.database.io`, `.latency`, `.operations` | 15 s |
| Database size and growth per day | `sqlserver.database.size` (`sqlquery`) | 60 s |
| Time since the last full backup | `sqlserver.database.backup.age` (`sqlquery`) | 60 s |
| SQL Agent jobs: last run, how long, failed | `sqlserver.agent.job.last_run`, `.duration`, `.failed` (`sqlquery`) | 60 s |
| The longest running query per database | `sqlserver.query.duration.max` (`sqlquery`) | 60 s |
| Databases: state, settings, log use, virtual log files, files, volumes; log and differential backups, the log chain, last good CHECKDB, damaged pages | `sqlserver.database.offline`, `sqlserver.log.*`, `sqlserver.file.size`, `sqlserver.volume.*`, `sqlserver.database.*` (`sqlquery/storage`) | 5 min |
| Availability Groups: replicas, queues, lag, sync; log shipping; cluster nodes | `sqlserver.ag.*`, `sqlserver.logshipping.*`, `sqlserver.cluster.node.owner` (`sqlquery/server`) | 60 s |
| SQL Agent: each job running now, next run, late, usual duration; runs and steps with their messages | `sqlserver.agent.job.*`, `sqlserver.job` rows (`sqlquery/jobs`) | 60 s |
| The server: version, CPU of SQL Server and of others, runnable tasks, workers, memory, grants waiting, dumps, SQL Server Agent, restarts; the machine's memory and operating system | `sqlserver.server.info` (with `os_name`, `os_release`), `sqlserver.cpu.*`, `sqlserver.workers.ratio`, `sqlserver.memory.*`, `sqlserver.os.memory.*`, `sqlserver.agent.stopped`, `sqlserver.server.*` (`sqlquery/server`) | 60 s |
| Backup history: each full, differential, and log backup with its start, finish, size, compressed size, copy-only, and device | `sqlserver.backup` rows (`sqlquery/backups`), kept as database activity | 5 min |
| Indexes: missing, use, writes, size, keys, escalations; statistics age of large tables | `sqlserver.index` rows (`sqlquery/indexes`) | 1 h |
| Query Store: each plan per interval, with waits; whether each database keeps it | `sqlserver.querystore` rows (`sqlquery/querystore`) | 15 min |
| Deadlocks with their graphs, from `system_health` | `sqlserver.deadlock` rows (`sqlquery/events`), each once | 60 s |
| Errors of severity 20 and above, memory errors, long waits, non-yielding schedulers, security and connectivity records, from `system_health` | `sqlserver.event` rows (`sqlquery/events`), each once | 60 s |
| Errors 825 and 833, from the error watch `veyra_errors`, and whether it runs | `sqlserver.event` rows (`sqlquery/events`), each once; `sqlserver.error_watch.running` (`sqlquery`) | 60 s |
| Plans of the 10 busiest statements, once per plan | `sqlserver.plan` rows (`sqlquery/plans`) | 15 min |
| The live view: busy sessions and blocking | `sqlserver.session` rows (`sqlquery/live`), kept as database activity | 30 s |
| Top queries over the range, per database | `sqlserver.statement.elapsed`, `.cpu`, `.executions`, `.logical_reads` (`sqlquery`) | 60 s |
| The text of those statements | `sqlserver.statement` rows (`sqlquery`), kept once a day | 60 s, a few each time |

- **Identity.** The `resource` processor adds `db.system.name=microsoft.sql_server` and `server.address` from
  `SQLSERVER_NAME` to everything, which makes the server one database block in Veyra, and each database a part of
  it. Telemetry from another Collector setup lands in the same block if it carries the same two attributes.
- **Rates.** Over a connection the receiver sends SQL Server's running totals for its "…/sec" counters, such as
  batch requests and deadlocks, under names ending in `.rate`. Veyra computes the rate from how the total changes, so
  deadlocks from before a window are never counted again. Deadlocks and the seconds waited per wait type are counted
  from how much the total rose, not from the rate, so one deadlock counts once however the samples fall in the minute
  (VEY-103). A total restarts only when it falls, as when SQL Server restarts: the agent stamps the totals with its own
  start time, so a restart of the agent alone counts nothing new (ADR 0033).
- **Only the server.** On Windows the receiver also reads the local machine's performance counters, whatever server
  it is told to read. The `filter/connection-only` processor drops them, so the server's figures arrive once, and
  never another machine's.
- **Statements.** Each minute the `sqlquery` receiver reads the busiest 100 statements of the last two minutes from
  `sys.dm_exec_query_stats`, with SQL Server's totals since the plan was cached. The busiest are picked from that
  view alone, in one pass; only those 100 are looked up in `sys.dm_exec_sql_text` and `sys.dm_exec_plan_attributes`
  for their text and database, which are their latest run's (VEY-96). A statement whose plan runs in several databases
  is counted under the database of its latest run. The `cumulativetodelta/statements` processor turns the totals into
  what each minute added; a plan cached after the agent started counts in full, so a query run once appears too.
  Veyra adds the minutes of the chosen range. Statements of Veyra's own agent are marked, carry their read's name,
  and are kept out of the ranking. The receiver's own top-query events are off: they count a statement only from the
  second time they see it (VEY-43).
- **Statement text (VEY-96).** The text, up to 4,000 characters, is not a metric attribute, which would make a series
  of every text: a second query of `sqlquery` sends it as a `sqlserver.statement` row keyed by the query hash, and
  Veyra keeps it once a day. It sends every text on its first read after the Collector starts, then the text of the
  statements first cached since its last read, and each of the others every seven minutes. A statement that turns busy
  shows its text within seven minutes. The text holds what the application sent, values included where the
  application writes them into the SQL instead of passing parameters.
- **Statements and plans (ADR 0020).** The statement series carry `plan_hash` too, so each plan of a statement is
  measured on its own and a plan change shows. Every 15 minutes `sqlquery/plans` sends the plan XML of the 10
  busiest statements, up to 2 MB each; Veyra keeps a plan once a day, reads its operators and warnings (implicit
  conversions, spills, joins without a condition, missing indexes with a `CREATE INDEX` to copy), and offers it as
  a `.sqlplan` file. A cached plan carries the values it was compiled with, such as the e-mail address a statement
  filtered by. From template 0.3.2 the agent replaces each `ParameterCompiledValue` and `ParameterRuntimeValue` with
  `(removed)` before sending, so the values never leave the network (VEY-126). The parameters' names and types stay,
  so implicit conversions still show, and the plan still opens in SSMS. For a parameter-sniffing case, an Admin can
  switch on **Keep parameter values in plans** for one server, under the Queries module in the wizard or on its
  integration page (VEY-163): that server's plans then arrive as they are, values included, until it is switched off
  again. The change is in the monitoring history. Literals the application writes into its SQL are not parameters: they
  stay in the statement text and in the plan's `StatementText`.
- **Databases, backups, and integrity (ADR 0020).** Every 5 minutes `sqlquery/storage` reads each database's state
  and settings, its log's use and virtual log files (`sys.dm_db_log_stats`), every file with its growth and maximum,
  the volumes under them (`sys.dm_os_volume_stats`, no agent on the machine needed), the age of log and differential
  backups, gaps in the log chain since the last full backup, the last good CHECKDB, and damaged pages. The Databases
  tab says what needs doing, with the statement to run, and when each volume fills at the pace of the last week.
- **Errors and events (ADR 0020).** `sqlquery/events` also sends every other event `system_health` keeps in its
  event files, each once: errors of severity 20 and above and errors 823 and 824, memory errors, lock waits
  over 30 seconds and latch waits over 15, non-yielding schedulers, and security and connectivity records. The Events
  tab words them. Errors 825 and 833 come from the error watch (ADR 0083) and raise `db-read-retry` and `db-slow-io`.
  Other errors below severity 20, such as failed SQL logins (18456), are only in SQL Server's error log. Reading it
  needs an agent on the server's own machine, and Veyra does not read it yet.
- **Availability (ADR 0020).** `sqlquery/server` also reads each Availability Group replica's role and health, each
  database's send and redo queues, lag, and synchronization, log shipping's delay against its own thresholds, and
  which cluster node runs the instance. A failover shows as a change of the primary within 15 minutes. Servers
  without them send nothing for them.
- **SQL Agent (ADR 0020).** Every minute `sqlquery/jobs` reads each enabled job's running time, next run, whether it
  is late, and its usual duration over its last 10 successful runs, and the runs and steps of the last 30 minutes with
  their messages, which Veyra keeps once each. The Jobs tab lists those that need a look in the Simple view and every
  job with its runs and steps of the last week in the Advanced view.
- **The server (ADR 0020).** Every minute `sqlquery/server` reads SQL Server's share of the CPU and everything else's
  from the scheduler monitor ring buffer, which Microsoft documents as unsupported but keeps stable (the CI check
  catches a change), runnable tasks, the share of worker threads in use, memory, grants waiting, memory dumps of the
  last day, whether SQL Server Agent runs, a restart in the last 15 minutes, and whether the version is past its end
  of extended support. The Server tab compares batch requests with the same hour of the week over the last four
  weeks, and the Waits tab explains the wait types with the most time. It also names the machine (ADR 0025): its
  physical memory (`sqlserver.os.memory.total`, from `sys.dm_os_sys_info`) and its operating system (`os_name` and
  `os_release` on `sqlserver.server.info`, from `sys.dm_os_host_info`). Azure SQL Database has neither, so its
  Overview shows neither.
- **Backup history (ADR 0025).** Every 5 minutes `sqlquery/backups` reads `msdb.dbo.backupset`, with the device from
  `msdb.dbo.backupmediafamily`, for the full, differential, and log backups that finished in the last 15 minutes, at
  most 500, newest first. Each is sent as a `sqlserver.backup` row keyed by its `backup_set_id` and timed when it
  finished, so Veyra keeps it once although three reads see it, for 90 days like the other records. The Backups tab
  shows them, their time per day, a 7-day grid, and each database's freshness by the backup rules' thresholds. Azure
  SQL Database and Managed Instance back up by themselves and keep no history to read, so their agents leave the read
  out and the tab says so. The existing grants on `backupset` and `backupmediafamily` cover it.
- **Indexes and statistics (ADR 0020).** Every hour `sqlquery/indexes` reads the missing indexes SQL Server noted and,
  per database, the 300 largest indexes with their reads and writes since SQL Server started, size, keys, included
  columns, and lock escalations, and the statistics of tables over 100,000 rows. Veyra turns them into advice with
  the statement to run: indexes to add, unused or duplicate ones to drop, heaps, stale statistics, and escalations.
  Index fragmentation is not read: measuring it scans the indexes.
- **Query Store (ADR 0020).** Every 15 minutes `sqlquery/querystore` reads the intervals that ended in the last 20
  minutes from every database with Query Store on, in one batch that names each database, with each plan's runs,
  time, CPU, reads, and the wait category it waited on most. A statement's page shows this history beyond the plan
  cache, over restarts. A database without Query Store is listed with the statement that turns it on, for a DBA.
  The `db-plan-regression` rule warns when a statement runs many times slower on its newest plan than its best.
- **Blocking and deadlocks (ADR 0020).** Blocking episodes come from the live view: the same head blocker in reads
  at most 75 seconds apart is one episode, so a server read every minute keeps its episodes whole. Deadlocks come
  from the event files of SQL Server's built-in `system_health` session, with a hash of their graph, and Veyra keeps
  each once, for 90 days by default. Every minute `sqlquery/events` reads on from where its last read stopped: each
  read ends with a bookmark, the file and offset of the last buffer it read, which the Collector passes to the next
  (VEY-96). The first read after the Collector starts, and one whose file the session has since dropped, reads the
  current file for the last five minutes. The session's ring buffer returns at most 4 MB of XML, and on a server that
  has run for days the newest events are the ones it cuts off, so the agent reads it only where `system_health`
  writes no file. The session writes its file up to two minutes after an event, so a deadlock can reach Veyra that
  much later. The bookmark arrives as a `sqlserver.bookmark` row, which Veyra drops.
- **The live view (ADR 0020).** Every 30 seconds by default `sqlquery/live` reads each session that runs a request,
  blocks or waits for another, holds a transaction open, or holds more than 8 MB of tempdb, at most 200, with its
  wait, blocker, transaction age, tempdb use, memory grant, program, host, login, and statement, plus one row of
  server-wide figures. It sees a session that sleeps with an open transaction, the usual head of a blocking chain,
  which the receiver's query samples miss; they are off. Each row arrives as a log record with a `veyra_record`
  column, which Veyra keeps in its store for database activity instead of the Log Explorer, for 7 days by
  default (Settings → Data and retention). Veyra's own sessions are left out unless they block or wait.
- **Light on the server (VEY-96).** Every read starts with `SET LOCK_TIMEOUT 5000`, `SET DEADLOCK_PRIORITY LOW`, and
  `SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED`: it takes no shared locks on `msdb` or the databases, gives up
  after five seconds behind another lock, and is the one SQL Server ends in a deadlock. A read that gives up shows on
  the integration page as a failing check and is tried again at its next interval. The metrics receivers end a read
  still running at their `timeout` (10 seconds for `sqlserver`, 30 for the minute's reads, one minute for storage).
  The reads that send rows have no timeout in the Collector, so the lock timeout is their guard. The Collector never
  starts a receiver's next read while its last still runs, so a slow read skips its turn instead of piling up.
- **Volume.** Around 300 series for a server with a few databases, plus four series for each statement that ranks
  among the busiest of a minute, and the live view's rows: a few hundred kilobytes a day for a quiet server, a few
  tens of megabytes for a busy one.

The `sqlquery` metric names are part of Veyra's contract: another setup that sends them under the same names and
units gets the same screen and rules.

## Built-in rules

Each rule has a switch and its levels on the **Settings** screen, under Alert rules.

| Rule | Advice | Warning | Critical | Clears |
| --- | --- | --- | --- | --- |
| Blocking: sessions blocked for 5 minutes | | 1 | 5 | none for 5 minutes |
| Deadlocks in the last 15 minutes | | 1 | | none for 30 minutes |
| Long query: the longest running query, per database | 5 min | 30 min | | below advice for 5 minutes |
| Backup age: time since the last full backup, per database | | 26 h | 50 h | a new backup |
| SQL Agent job: the last run failed, per job | | failed | | the next run succeeds |
| Head blocker: the longest any request has waited behind another session | | 1 min | 5 min | nothing waits |
| Open transaction: a session holding a transaction open without running anything | | 10 min | 30 min | below warning |
| Session filling tempdb: the largest share of tempdb one session holds | | 25 % | 50 % | below warning |
| Plan regression: times slower on the newest plan than the best, last hour | | 3× | 10× | below warning |
| Database not online, per database | | | not online | online |
| Log filling: share of the log in use, per database | | 80 % | 95 % | below warning |
| Virtual log files, per database | | 1,000 | 10,000 | below warning |
| Database volume space: share in use, per volume | | 85 % | 95 % | below warning |
| Log backup age, per database in full or bulk-logged recovery | | 1 h | 4 h | a new log backup |
| Broken log chain, per database | | | a gap | a new full backup |
| Integrity check age: since the last good CHECKDB, per database | | 8 days | 15 days | a good check |
| Damaged pages, per database | | | 1 | repaired |
| SQL Server CPU | | 80 % | 95 % | below warning |
| CPU taken by other processes | | 25 % | 50 % | below warning |
| Worker threads in use | | 80 % | 95 % | below warning |
| Memory grants waiting | | 1 | 5 | none |
| Machine low on memory, for 5 minutes in a row | | | low | memory again |
| Memory dump in the last day | | | 1 | none for a day |
| SQL Server Agent stopped | | | stopped | running |
| Restart in the last 15 minutes | | | restarted | 15 minutes up |
| Version out of support | | | out of support | upgraded |
| Job running long: times its usual duration, per job, after 5 minutes | | 2× | 4× | it finishes |
| Job did not run: 15 minutes after its scheduled time, per job | | | late | it runs |
| Severe error: severity 20 and above, or 823/824, in 15 minutes, but not a client's broken connection | | | 1 | none for 15 minutes |
| Memory error in 15 minutes | | | 1 | none for 15 minutes |
| Failed logins and permission checks in 15 minutes, but not the Veyra agent's own logins | | 10 | 50 | below warning |
| Replica not healthy, per replica | | | not healthy | healthy |
| Replica falling behind: log to send or redo, per database | | 100 MB | 1 GB | below warning |
| Database not synchronizing, per database | | | not synchronizing | synchronizing |
| Failover, per availability group | | | in 15 minutes | 15 steady minutes |
| Log shipping behind its threshold, per database | | | behind | caught up |

A client's connection that closed or broke while it logged in or sent a request (errors 4014, 17830, 17832, 17835,
and 17836) is severity 20 too, but says nothing of the server: usually the client gave up or timed out. The severe
error rule leaves them out, and the Events tab shows them as cautions. The details of a severe error, memory error, or
failed logins alert list each error the rule counted, with its number, severity, and message (VEY-61).

The low-memory rule opens only when the machine signals low memory for 5 minutes in a row; Settings changes the
minutes under "Held for". Windows signals for a moment now and then while plenty stays free, and SQL Server only
trims its caches, so a single reading opened and resolved a warning every few minutes (VEY-106). Its details show
what Veyra saw over the last day: the free memory and its lowest, how often and how long the signal came on, the
memory SQL Server holds and aims for, and its max server memory. When max server memory is not set, or leaves the
machine less than the larger of 4 GB and a tenth of its memory, they suggest a value with the statements to set it.

Each of the Veyra agent's own logins makes SQL Server's security record note Windows error 5023, and an agent that
restarts logs in with every reader at once. From template 0.2.1 the agent marks the records of its own sessions: a
session that is still open, is named `veyra-collector`, and logged in within ten seconds of the record. The failed
logins rule leaves those out, and the Events tab shows them as needing nothing, so only the Advanced view lists them
(VEY-97). Error 5023 from any other login still counts: it can mean a Windows login whose account was made again and
no longer matches the one SQL Server knows.

The backup rule leaves `tempdb` alone, and every database that has never had a full backup. Databases that are not
backed up on purpose can be listed by name on the Settings screen.

## The server's screen

A SQL Server opens on its **Overview** (VEY-62): a weather card for each area (Live, Queries, Waits, Blocking,
Databases, Jobs, Events, Server, in both views), worst first. An area's weather comes from the
server's open alerts of the rules that belong to it, and its sentence from the worst of them, or from the server's
figures when none is open. Each card opens its tab. Each tab is its own address (`/databases/<engine>/<server>/<area>`,
the Databases tab at `storage`), so Back returns through the tabs; an older address that names its tab as `?tab=`
moves there. The server's name in the bar at the top switches to another
database server on the same tab, and the alert banner closes with ×. Tiles that lead somewhere say where: Blocked opens
who blocks whom, the longest request and the oldest open transaction open their session, the Waits tab's Blocked and
Deadlocks open the Blocking tab, and a finding under Needs doing opens its database.

### Performance

The Overview's **Performance** card (VEY-232) opens with three lines in words, each a link to the area behind it: CPU's
average and peak over the range (Queries), the memory SQL Server has committed with its share of the machine (Server),
and the wait time per second with the wait type most of it went to (Waits). Memory is `sqlserver.memory.committed`,
falling back to the receiver's `sqlserver.memory.usage` for an agent that does not send it.

One chart follows: CPU and memory on a percent scale that fits their values, and waits dashed on a scale of their own
at the right; the readout names each in its unit. The alerts that opened on the server and the events that need something over the range are marks above the chart,
one per hour, the issue's own words or how many there were. Events are read as Simple's Events area reads them: what
the server rates ok, as system_health's heartbeat, network records, and the agent's own logins, is never an issue.
The same event again within minutes is one issue that counts them, as `9 × A login or permission check failed`. A gap in the
lines means no data came.

Click an hour, a mark, or drag across the chart to pick a window. The pick stays in the address (`when=`) as a chip
that clears it, with **Use as range**. Under the chart the window's CPU, memory, and waits are summed up, **What went
wrong** lists its alerts (each opening its page) and events (each opening **Events** around it), and **Look into it**
opens the sessions at its start on **Live**, and the **Statements**, **Waits**, **Blocking**, and **Events** of exactly
that window.

### Live and Watch now

The **Live** area shows the agent's newest live read: what runs, waits, and blocks now. Simple leads with Veyra's
finding, then four tiles, who waits for whom, and **Running now**, every running request longest first; Advanced adds
the blocking tree and **Sessions**, every session that runs, blocks or waits, holds a transaction open, or holds over
8 MB of tempdb. The line at the top says how old the newest read is. The agent reads every 30 seconds by default, so a
request shows up to 30 seconds late, and one shorter than that may never show; idle connections are not listed.

**Watch now** (ADR 0085), beside that line, has the agent read the live view every **5 seconds** for **10 minutes**,
then go back to its interval by itself, and the tab asks every 2.5 seconds meanwhile. It starts with the agent's next
check-in, within 30 seconds. **Keep watching** adds 10 minutes from then and **Stop** ends it at once; nothing
extends it without a click, so a page left open does not keep a server watched. A watch belongs to the server:
everyone on its Live tab sees it, who started it, and when it ends. Starting and stopping need Edit on Databases, and
each start and stop is recorded in the settings history. Only SQL Servers a Veyra agent reads, with Activity and
blocking switched on, can be watched.

What a watch costs: only the live read runs more often; the server's other reads, the plan cache, and Query Store are
untouched. Measured with `integrations/sqlserver/test/measure.sh` on SQL Server 2022 with 16,800 statements in its
plan cache under load, one live read takes about 64 ms of CPU and 40 logical reads, so a watch costs about 1.3% of
one core for its 10 minutes. The read never holds others up (see *Light on the server*).

Starting and ending a watch change the agent's configuration, so its Collector restarts, as it does when a server, a
probe, or a setting changes. A restart does not make the server do its work again: the heavy reads (plans, Query
Store, indexes, configuration, backups) first run one interval after the Collector starts, and the statement text keeps
its bookmark in a file on the agent's machine, so it reads on from where it was instead of reading the text of all the
busiest 100 statements again.
The file lies in the agent's own folder: `C:\ProgramData\Veyra Agent\state\collector` on Windows,
`/var/lib/veyra-agent/collector` on Linux and in the agent container. Measured with
`integrations/sqlserver/test/restart.sh`, a restart costs the server under 0.2 s of CPU.

### Waits

The **Waits** area says what the server waited for over the range (ADR 0058). Simple has one sentence: the kind of
waiting that took the most time, its share of all waiting against the same length of time just before, and, when it is
clearly above that usual, what usually fixes it. Four figures follow (the three largest kinds and all waiting
together, each with its usual) and the three largest kinds in words. Each explains itself with its question mark and
leads where its cause is: locks to **Blocking**, the disk and memory to **Queries** by reads, the CPU to **Queries** by
CPU, all waiting to **Queries**, anything else to the sessions waiting now on **Live**.

Advanced adds **Waits by hour**: a heat map of the same waits by SQL Server's own names (`LCK_M_U`, `PAGEIOLATCH_SH`),
one cell per step, or by category with **Categories**. A week reads as one cell an hour. Click a cell, or drag across
cells, to pick them: the pick stays in the address (`cells=`) as a chip that clears it, and never changes the range;
**Use as range** does that on purpose. A pick the range no longer holds, after a narrower range, leaves the address. Below, **Statements that waited** ranks on the server the statements the live
view saw waiting in the pick (the whole range without one), with their runs, average and longest wait, the session
that blocked them most, their plans, and the tuning advisor's advice. Every heading sorts on the server, in an order
of its own (`waitsSort=`), so Queries' order never reaches it. Work SQL Server gives no query hash, such as a backup,
RESTORE, or DBCC, is a row of its own command with the program that ran it; a backup opens the server's backups. The
heat map counts every wait while the live view reads sessions every 30 seconds, so the waits of SQL Server's own work,
or of work shorter than one read, are on the map but not in the list. A picked category is read as its wait types once the
heat map has answered. In Advanced, **Wait types** below lists each type explained, and opens it picked on the map.

### Where each mark leads

Every chart, grid, and table of a database server is one of the shared instruments, and each mark leads on, keeping
the range:

- A statement, wherever it is named, opens its page under the server (`/databases/<engine>/<server>/queries/<hash>`);
  a plan opens that page on the plan (`?plan=`).
- A moment of a server's chart (CPU, sessions, blocked sessions) opens **Live** as it was then (`live?at=`); on the
  Overview's Performance chart it picks that hour instead, and the window's panel opens Live and the other areas.
- A wait type opens **Waits** with that type picked. A day of the backups' grid lists that day's backups below,
  read from the server for that day (`day=`), with a chip that clears it.
- A database opens its details under **Storage**, scrolled to and pulsed; a volume short of space opens its rule's
  fix.
- A blocking chain opens its tree (`chain=`); when that session no longer heads a chain, the tree says so and offers
  the first one. A session opens beside Live's list (`session=`), and a SQL Agent job opens its runs and a run its
  steps (`job=`, `run=`).
- Simple never leads to a part only Advanced shows: there, Deadlocks and a deadlock event open the deadlock rule's fix,
  and Backups in the range opens each database's freshness.

### Tuning advisor

The **Queries** tab opens with **What to do first** (ADR 0044): Veyra reads the plans and figures of the server's 30
busiest statements over the range and lists the fixes that help most, each with why it costs time, what to do, a
script to review, and the statements it helps. A statement's page lists its own advice under **How to fix it**, the
worst first. The rules, all from the newest captured plan and the statement's figures; nothing leaves the server:

| Advice | When |
| --- | --- |
| Lookups an index could answer | A key or RID lookup after an index seek: add the fetched columns to that index |
| A scan of a large table for few rows | A scan with a condition on 10,000 rows or more that keeps a tenth or less |
| A condition that cannot seek | A function around a column, such as `ISNULL` or `YEAR`, or `LIKE '%…'` |
| A scalar function | A user-defined function called once a row |
| A costly sort | A sort of a quarter of the plan's cost or more |
| Missing statistics, an optimizer timeout, a memory grant warning | The plan's own warnings |
| Waiting more than working | Elapsed time three times its CPU time or more: see its waits and the Blocking tab |
| Heavy reads | 10,000 pages, 80 MB, or more a run |
| Missing index, wrong parameter type, spill, join without a condition, slower plan | As before (ADR 0020) |

Index advice is checked against the indexes the agent reads every hour: when an index already starts with the keys,
or the keys start with its keys, the script widens that index with `DROP_EXISTING` instead of adding a near copy, and
an index that already covers everything needs no advice. On the server's list, index advice for the same table and
keys is one fix for every statement it helps. Simple lists five fixes, Advanced up to 20. The plans hold estimates,
not actual row counts, so a script is a suggestion for a DBA: it takes space and slows writes to the table.

On a window 1800 px wide or more, the server's open alerts stand in a rail on the right instead of the banner
(VEY-63): the worst first, each opening its details, with what it means and how to fix it. Closing the rail closes
the banner too, until another alert opens.

### System

The **System** switch in the bar, off until you turn it on, shows what the server does for itself (VEY-64). Off,
every tab lists the applications' work only, and says under the list how many system rows it hides. Veyra leaves
them out on the server, before it cuts a list to its top rows (VEY-66), so msdb's history never takes the place of
an application's index, and **Rank by** on the Queries tab finds the statement that reads or runs the most even when
others took more time. The Live tab's filters are applied by the server too. What System hides:

| Tab | Hidden while System is off |
| --- | --- |
| Queries, Overview | Statements in master, model, msdb, or tempdb, and statements that read only the catalog, DMVs, system tables, or server properties: SSMS's Object Explorer, change tracking's and Query Store's cleanup, other tools' checks |
| Waits | Idle waits of background tasks, such as `XE_TIMER_EVENT` and `PWAIT_EXTENSIBILITY_CLEANUP_TASK` (the chart never showed them) |
| Databases | master, model, msdb, and tempdb, with their findings under Needs doing and their indexes |
| Jobs | Jobs SQL Server sets up itself: policy management, SSIS, the utility, the data collector, replication, mirroring |

PostgreSQL hides `postgres`, `template0`, and `template1`, and catalog tables; its wraparound tile still counts every
database. Alerts watch system rows either way, and a tab names a hidden database or job that has an alert open, such as
"msdb has an open alert". The choice holds for every server and tab in this browser. Veyra reads a statement's text,
not a parse tree, so an unusual one can land on the other side of the switch; nothing is lost, only listed apart.

## When a tab says Veyra cannot read it

Every 5 minutes the agent asks SQL Server which of the permissions above its login has (`HAS_PERMS_BY_NAME`) and
sends the answer as `sqlserver.login.permission.missing`: 1 for each permission the login lacks. A tab that needs a
missing permission says so at the top, in every look: what it cannot read, which permission is missing, and the statements that grant
it. Until then the tab does not claim that all is well, since an empty answer proves nothing.

A login created before Veyra read job steps, Query Store, indexes, and the configuration lacks some of the newer
grants. Run the statements the tab shows as an administrator; the notice goes away within 5 minutes.

## When Veyra is unreachable

The `otlphttp` exporter holds up to 1,000 batches in memory and retries each one for up to 10 minutes; a batch that
still fails after that is dropped, so an outage longer than 10 minutes leaves a gap. The memory limiter keeps the
Collector under 128 MiB.

## Check it

Within a minute, the server appears under Databases on the **Metrics** page. If it does not, the Collector's log
(`docker logs veyra-sqlserver`, or the Windows Event Log for the service) says why:

- `Login failed for user` for a wrong user or password, and `The SELECT permission was denied` for a missing grant
  from step 1.
- `x509: negative serial number` or `certificate signed by unknown authority` for the certificate (step 4).
- `401` from Veyra for a wrong key, and connection errors for a wrong endpoint.

On an idle server, such as one on a developer's machine, the Live and Blocking tabs stay quiet. To see them at work,
run [`samples/sqlserver-workload`](../../samples/sqlserver-workload/README.md) for a few minutes: a blocking chain, a
long query, and a deadlock each minute, all in a database of its own.

To check a change to the configuration, run the same check as CI, which needs Docker and Node.js. It also runs the
connection probe of `probe.yaml` against the server and checks the template's version header:

```bash
bash integrations/sqlserver/test/run.sh
```

To see what a change costs the server, measure the agent with each version. It fills the plan cache and the
`system_health` file as a busy server has them, runs the Collector for six minutes, and prints each read's CPU and
logical reads (see [What each read costs](#what-each-read-costs)). It takes about 15 minutes:

```bash
bash integrations/sqlserver/test/measure.sh                           # the current version
bash integrations/sqlserver/test/measure.sh ../collector.0.3.2.yaml   # the previous one
```

To see what a restart of the agent's Collector costs the server (ADR 0085), `restart.sh` restarts it twice under the
same load and prints how often each read ran, with the bookmark kept as Veyra configures an agent, or without it
(`plain`). It takes about 8 minutes:

```bash
bash integrations/sqlserver/test/restart.sh          # as Veyra configures an agent
bash integrations/sqlserver/test/restart.sh plain    # the template alone
```
