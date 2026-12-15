#!/usr/bin/env bash
# Measures what restarting the agent's Collector costs a SQL Server (ADR 0085). Veyra restarts it whenever an agent's
# configuration changes: a server added or changed, a probe, a watch started or ended. Starts a server with a large
# system_health event file and a plan cache under load, runs the Collector, restarts it twice, and prints how often
# each read ran and what it cost, from SQL Server's own statistics of the agent's statements, then the reads that
# read on from a bookmark statement by statement.
#
# Needs Docker. Run from anywhere:
#   bash integrations/sqlserver/test/restart.sh          the template as Veyra configures an agent (restart.yaml)
#   bash integrations/sqlserver/test/restart.sh plain    the template alone, for comparison
# MSSQL_IMAGE_TAG picks the SQL Server version.
set -euo pipefail

cd "$(dirname "$0")"

MODE="${1:-veyra}"
SA_PASSWORD="Sa-$(openssl rand -hex 16)"
MONITOR_PASSWORD="Mon-$(openssl rand -hex 16)"
# A folder of its own, so the two modes, a check, and a measurement can run side by side.
VEYRA_OUT="./out/restart-$MODE"
VEYRA_MORE=$([ "$MODE" = plain ] && echo to-file.yaml || echo restart.yaml)
export VEYRA_OUT VEYRA_MORE SA_PASSWORD MONITOR_PASSWORD

compose() {
  docker compose --project-name "veyra-sqlserver-restart-$MODE" --file compose.yml --profile collector "$@"
}

sqlcmd() {
  # MSYS_NO_PATHCONV keeps Git Bash on Windows from rewriting the tool's path.
  MSYS_NO_PATHCONV=1 compose exec -T mssql /opt/mssql-tools18/bin/sqlcmd -C -b -S localhost -U sa -P "$SA_PASSWORD" "$@"
}

cleanup() {
  compose down --volumes --remove-orphans > /dev/null 2>&1 || true
}
trap cleanup EXIT

rm -rf "$VEYRA_OUT"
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

# A server that has run for weeks has system_health files of tens of megabytes; the events read's first run reads the
# whole current file, and without a kept bookmark every start of the Collector is a first run.
sqlcmd -Q "ALTER EVENT SESSION system_health ON SERVER ADD EVENT sqlserver.sql_statement_completed;" > /dev/null
sqlcmd -Q "SET NOCOUNT ON; DECLARE @i int = 0; WHILE @i < 150000 SET @i += 1;" > /dev/null
sqlcmd -Q "ALTER EVENT SESSION system_health ON SERVER DROP EVENT sqlserver.sql_statement_completed;" > /dev/null
sqlcmd -h -1 -Q "SET NOCOUNT ON;
  SELECT CONCAT('system_health files: ', COUNT(*), ', ', SUM(size_in_bytes) / 1048576, ' MB')
  FROM sys.dm_os_enumerate_filesystem('/var/opt/mssql/log', 'system_health*.xel');" 2> /dev/null || true

# Ad-hoc statements throughout, so the plan cache is full and the statement reads have work.
WORKLOAD="SET NOCOUNT ON;
DECLARE @end datetime2 = DATEADD(SECOND, 300, SYSDATETIME()), @i int = 0, @sql nvarchar(400);
WHILE SYSDATETIME() < @end
BEGIN
  SET @i += 1;
  SET @sql = N'SELECT COUNT(*) FROM dbo.Orders AS o WHERE o.Id > ' + CONVERT(nvarchar(10), @i % 5000)
    + N' AND o.CustomerId <> ' + CONVERT(nvarchar(10), @i);
  EXEC (@sql);
  IF @i % 50 = 0 WAITFOR DELAY '00:00:00.500';
END"
sqlcmd -d shop -Q "$WORKLOAD" > /dev/null 2>&1 &

compose up --detach collector
echo "Collecting ($MODE), restarting the Collector twice..."
sleep 75
compose restart collector > /dev/null
sleep 75
compose restart collector > /dev/null
sleep 75
compose stop collector > /dev/null
compose logs --no-color collector > "$VEYRA_OUT/collector.log" 2>&1

if grep -q '"error"' "$VEYRA_OUT/collector.log"; then
  echo "The Collector logged errors:"
  grep '"error"' "$VEYRA_OUT/collector.log" | head -10
fi

# Each read by the name its SQL starts with, as measure.sh names them.
sqlcmd -W -s '|' -Q "SET NOCOUNT ON;
  WITH agent AS (
    SELECT LTRIM(RTRIM(SUBSTRING(t.text, CHARINDEX('veyra-agent:', t.text) + 12,
             CHARINDEX('*/', t.text, CHARINDEX('veyra-agent:', t.text)) - CHARINDEX('veyra-agent:', t.text) - 12)))
             AS [read],
           qs.execution_count, qs.total_worker_time, qs.total_logical_reads
    FROM sys.dm_exec_query_stats AS qs
    CROSS APPLY sys.dm_exec_sql_text(qs.sql_handle) AS t
    WHERE t.text LIKE '%veyra-agent:%' AND t.text NOT LIKE '%restart.sh%'
  )
  SELECT [read], MAX(execution_count) AS runs,
         CONVERT(decimal(12, 1), SUM(total_worker_time) / 1000.0) AS cpu_ms,
         SUM(total_logical_reads) AS reads
  FROM agent
  GROUP BY [read]
  ORDER BY cpu_ms DESC /* restart.sh */" | tee "$VEYRA_OUT/restart.txt"

# The reads that read on from a bookmark, statement by statement: a first run reads everything, the next ones only
# what is new. Without a kept bookmark, every start of the Collector is a first run.
sqlcmd -W -s '|' -Q "SET NOCOUNT ON;
  SELECT LEFT(REPLACE(REPLACE(SUBSTRING(t.text, qs.statement_start_offset / 2 + 1, 400), CHAR(10), ' '), CHAR(13), ' '),
              80) AS [statement],
         qs.execution_count AS runs,
         CONVERT(decimal(12, 1), qs.total_worker_time / 1000.0) AS cpu_ms,
         CONVERT(decimal(12, 1), qs.max_worker_time / 1000.0) AS max_cpu_ms,
         qs.total_logical_reads AS reads
  FROM sys.dm_exec_query_stats AS qs
  CROSS APPLY sys.dm_exec_sql_text(qs.sql_handle) AS t
  WHERE (t.text LIKE '%veyra-agent: events%' OR t.text LIKE '%veyra-agent: statement text%')
    AND t.text NOT LIKE '%restart.sh%'
  ORDER BY qs.total_worker_time DESC /* restart.sh */" | tee -a "$VEYRA_OUT/restart.txt"
