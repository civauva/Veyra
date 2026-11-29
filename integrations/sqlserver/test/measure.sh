#!/usr/bin/env bash
# Measures what the agent costs a SQL Server (VEY-96): starts a server with a plan cache full of ad-hoc statements and
# a large system_health event file, as a busy production server has, runs the Collector with one template version for
# a few minutes while the statements keep running, and prints the CPU, reads, and time of each of the agent's reads,
# from SQL Server's own statistics of the agent's statements.
#
# Needs Docker. Run from anywhere:
#   bash integrations/sqlserver/test/measure.sh                                 the current template
#   bash integrations/sqlserver/test/measure.sh ../collector.0.2.1.yaml        another version, relative to this folder
# MEASURE_SECONDS sets how long the Collector runs (default 360). MSSQL_IMAGE_TAG picks the SQL Server version.
set -euo pipefail

cd "$(dirname "$0")"

VEYRA_TEMPLATE="${1:-../collector.yaml}"
MEASURE_SECONDS="${MEASURE_SECONDS:-360}"
SA_PASSWORD="Sa-$(openssl rand -hex 16)"
MONITOR_PASSWORD="Mon-$(openssl rand -hex 16)"
# A folder of its own, so a check (run.sh) can run at the same time.
VEYRA_OUT=./out/measure
# The reads of every 15 minutes and every hour run every 2 minutes, so a few minutes measure them too.
VEYRA_MORE=measure.yaml
export VEYRA_TEMPLATE VEYRA_OUT VEYRA_MORE SA_PASSWORD MONITOR_PASSWORD

compose() {
  docker compose --project-name veyra-sqlserver-measure --file compose.yml --profile collector "$@"
}

sqlcmd() {
  # MSYS_NO_PATHCONV keeps Git Bash on Windows from rewriting the tool's path.
  MSYS_NO_PATHCONV=1 compose exec -T mssql /opt/mssql-tools18/bin/sqlcmd -C -b -S localhost -U sa -P "$SA_PASSWORD" "$@"
}

cleanup() {
  compose down --volumes --remove-orphans > /dev/null 2>&1 || true
}
trap cleanup EXIT

mkdir -p "$VEYRA_OUT"
: > "$VEYRA_OUT/telemetry.jsonl"

compose up --detach mssql

echo "Waiting for SQL Server..."
for _ in $(seq 1 60); do
  if sqlcmd -Q "SELECT 1" > /dev/null 2>&1; then
    break
  fi
  sleep 2
done

sqlcmd -v MONITOR_PASSWORD="$MONITOR_PASSWORD" -i /dev/stdin < seed.sql > /dev/null

# A server that has run for weeks has system_health files of tens of megabytes, almost all of it older than the five
# minutes the events read sends. For a short while every statement is recorded too, which writes as much; the session
# then goes back to its usual events, and the Collector starts once they are older than five minutes.
echo "Filling the system_health event file..."
sqlcmd -Q "ALTER EVENT SESSION system_health ON SERVER ADD EVENT sqlserver.sql_statement_completed;" > /dev/null
sqlcmd -Q "SET NOCOUNT ON; DECLARE @i int = 0; WHILE @i < 150000 SET @i += 1;" > /dev/null
sqlcmd -Q "ALTER EVENT SESSION system_health ON SERVER DROP EVENT sqlserver.sql_statement_completed;" > /dev/null
sqlcmd -h -1 -Q "SET NOCOUNT ON;
  SELECT CONCAT('system_health files: ', COUNT(*), ', ', SUM(size_in_bytes) / 1048576, ' MB')
  FROM sys.dm_os_enumerate_filesystem('/var/opt/mssql/log', 'system_health*.xel');" 2> /dev/null || true

# What an application with an ORM sends: the same few statements with their values written into the SQL, so the plan
# cache holds one plan for every value. They run throughout, so each is recent when the agent reads.
WORKLOAD="SET NOCOUNT ON;
DECLARE @end datetime2 = DATEADD(SECOND, $((MEASURE_SECONDS + 420)), SYSDATETIME()), @i int = 0, @sql nvarchar(600);
WHILE SYSDATETIME() < @end
BEGIN
  SET @i += 1;
  SET @sql = CASE @i % 4
    WHEN 0 THEN N'SELECT TOP (5) o.Id, o.Status FROM dbo.Orders AS o JOIN dbo.Orders AS p ON p.Id = o.Id
                 WHERE o.CustomerId = ' + CONVERT(nvarchar(10), @i % 100) + N' AND o.Id > ' + CONVERT(nvarchar(10), @i)
    WHEN 1 THEN N'SELECT COUNT(*) FROM dbo.Orders AS o JOIN dbo.Orders AS p ON p.CustomerId = o.CustomerId
                 WHERE o.Id = ' + CONVERT(nvarchar(10), @i % 5000)
    WHEN 2 THEN N'UPDATE dbo.Orders SET Status = N''seen'' WHERE Id = ' + CONVERT(nvarchar(10), @i % 5000)
                 + N' AND CustomerId IN (SELECT CustomerId FROM dbo.Orders WHERE Id < '
                 + CONVERT(nvarchar(10), @i % 50) + N')'
    ELSE N'SELECT o.Status, COUNT(*) FROM dbo.Orders AS o WHERE o.CustomerId BETWEEN ' + CONVERT(nvarchar(10), @i % 90)
                 + N' AND ' + CONVERT(nvarchar(10), @i % 90 + 10) + N' GROUP BY o.Status HAVING COUNT(*) > 0'
    END;
  EXEC (@sql);
  IF @i % 50 = 0 WAITFOR DELAY '00:00:00.500';
END"
sqlcmd -d shop -Q "$WORKLOAD" > /dev/null 2>&1 &
sleep 360

compose up --detach collector
echo "Collecting with $VEYRA_TEMPLATE for $MEASURE_SECONDS seconds..."
sleep "$MEASURE_SECONDS"
compose stop collector > /dev/null
compose logs --no-color collector > "$VEYRA_OUT/collector.log" 2>&1

if grep -q '"error"' "$VEYRA_OUT/collector.log"; then
  echo "The Collector logged errors:"
  grep '"error"' "$VEYRA_OUT/collector.log" | head -10
fi

sqlcmd -h -1 -Q "SET NOCOUNT ON;
  SELECT CONCAT('plan cache: ', COUNT(*), ' statements') FROM sys.dm_exec_query_stats;"

# Each read by the name its SQL starts with; the sqlserver receiver's own queries, which carry no name, together. The
# last run shows a read once it has settled: the events read's first run reads the whole file, the next ones only
# what is new.
sqlcmd -W -s '|' -Q "SET NOCOUNT ON;
  WITH agent AS (
    SELECT CASE WHEN t.text LIKE '%veyra-agent:%'
                THEN LTRIM(RTRIM(SUBSTRING(t.text, CHARINDEX('veyra-agent:', t.text) + 12,
                       CHARINDEX('*/', t.text, CHARINDEX('veyra-agent:', t.text))
                         - CHARINDEX('veyra-agent:', t.text) - 12)))
                ELSE '(sqlserver receiver)' END AS [read],
           qs.execution_count, qs.total_worker_time, qs.total_logical_reads, qs.total_elapsed_time,
           qs.last_worker_time, qs.last_logical_reads
    FROM sys.dm_exec_query_stats AS qs
    CROSS APPLY sys.dm_exec_sql_text(qs.sql_handle) AS t
    WHERE t.text NOT LIKE '%measure.sh%'
      AND (t.text LIKE '%veyra-agent:%' OR t.text LIKE '%@@SERVERNAME%')
  )
  SELECT [read], MAX(execution_count) AS runs,
         CONVERT(decimal(12, 1), SUM(total_worker_time) / 1000.0) AS cpu_ms,
         CONVERT(decimal(12, 1), SUM(total_worker_time) / 1000.0 / MAX(execution_count)) AS cpu_ms_per_run,
         SUM(total_logical_reads) / MAX(execution_count) AS reads_per_run,
         CONVERT(decimal(12, 1), SUM(total_elapsed_time) / 1000.0 / MAX(execution_count)) AS elapsed_ms_per_run,
         CONVERT(decimal(12, 1), SUM(last_worker_time) / 1000.0) AS last_cpu_ms,
         SUM(last_logical_reads) AS last_reads
  FROM agent
  GROUP BY [read]
  ORDER BY cpu_ms DESC /* measure.sh */" | tee "$VEYRA_OUT/measure-$(basename "$VEYRA_TEMPLATE" .yaml).txt"

# The events read statement by statement: from 0.3.0 its first run reads the whole current file and the next ones
# read on from their bookmark, each in a statement of its own.
sqlcmd -W -s '|' -Q "SET NOCOUNT ON;
  SELECT LEFT(REPLACE(REPLACE(SUBSTRING(t.text, qs.statement_start_offset / 2 + 1, 400), CHAR(10), ' '), CHAR(13), ' '),
              90) AS [statement],
         qs.execution_count AS runs,
         CONVERT(decimal(12, 1), qs.total_worker_time / 1000.0 / qs.execution_count) AS cpu_ms_per_run,
         qs.total_logical_reads / qs.execution_count AS reads_per_run
  FROM sys.dm_exec_query_stats AS qs
  CROSS APPLY sys.dm_exec_sql_text(qs.sql_handle) AS t
  WHERE t.text LIKE '%veyra-agent: events%' AND t.text NOT LIKE '%measure.sh%'
  ORDER BY qs.total_worker_time DESC /* measure.sh */" \n  | tee -a "$VEYRA_OUT/measure-$(basename "$VEYRA_TEMPLATE" .yaml).txt"
