using System.ComponentModel;
using ModelContextProtocol.Server;
using static Veyra.Mcp.Tools.ToolArguments;

namespace Veyra.Mcp.Tools;

/// <summary>
/// The tools an AI agent investigates with (ADR 0084). Each is one read of Veyra's REST API, made as the agent's key
/// through <see cref="AgentReader"/>; none changes anything. Their descriptions are what the agent reads to choose.
/// </summary>
/// <param name="reader">Reads for the agent.</param>
[McpServerToolType]
internal sealed class AgentTools(AgentReader reader)
{
    private const string _range = "The window: 15m, 1h, 6h, 24h, or 7d. 1h when left out.";

    /// <summary>The Overview's opening.</summary>
    [McpServerTool(Name = "what_needs_attention", ReadOnly = true, Idempotent = true)]
    [Description("Start here. How everything stands now: the verdict, the problems that need someone, what changed "
        + "recently, and what is coming up, each naming the thing it is about.")]
    public Task<string> WhatNeedsAttentionAsync(CancellationToken cancellationToken) =>
        Read("what_needs_attention", new(), _ => "/api/v1/overview/headline", cancellationToken);

    /// <summary>Things by name, kind, or health.</summary>
    [McpServerTool(Name = "find_things", ReadOnly = true, Idempotent = true)]
    [Description("Finds services, hosts, containers, database servers, jobs, and checks, worst first, with their "
        + "health. Use it to learn the exact names other tools take.")]
    public Task<string> FindThingsAsync(
        [Description("Part of a name to look for.")] string? search = null,
        [Description("Only one kind: service, host, container, database, job, or check.")] string? kind = null,
        [Description("Only these: critical, warning, silent, or ok.")] string? health = null,
        [Description("At most this many, up to 100.")] int? limit = null,
        CancellationToken cancellationToken = default) =>
        Read(
            "find_things",
            new() { ["search"] = search, ["kind"] = kind, ["health"] = health, ["limit"] = limit },
            _ => Route(
                "/api/v1/things",
                [],
                ("search", search),
                ("kind", kind),
                ("health", health),
                ("limit", Limit(limit, 100).ToString(System.Globalization.CultureInfo.InvariantCulture))),
            cancellationToken);

    /// <summary>Search across signals.</summary>
    [McpServerTool(Name = "search", ReadOnly = true, Idempotent = true)]
    [Description("Searches services, hosts, databases, operations, and log records for a text, as the search box does.")]
    public Task<string> SearchAsync(
        [Description("The text.")] string text,
        [Description(_range)] string? range = null,
        CancellationToken cancellationToken = default) =>
        Read(
            "search",
            new() { ["text"] = text, ["range"] = range },
            now => Route("/api/v1/search", [], [("q", Text("text", text, 200)), .. Window(range, now)]),
            cancellationToken);

    /// <summary>Alerts of the last days.</summary>
    [McpServerTool(Name = "list_alerts", ReadOnly = true, Idempotent = true)]
    [Description("Alerts of the last days, newest first: the rule, the thing, the level, the measure, and when.")]
    public Task<string> ListAlertsAsync(
        [Description("open (default) or all.")] string? state = null,
        [Description("How many days back, 1 to 30; 7 when left out.")] int? days = null,
        [Description("Only alerts about this thing, as kind:name, such as service:checkout.")] string? thing = null,
        [Description("At most this many, up to 100.")] int? limit = null,
        CancellationToken cancellationToken = default) =>
        Read(
            "list_alerts",
            new() { ["state"] = state, ["days"] = days, ["thing"] = thing, ["limit"] = limit },
            _ => Route(
                "/api/v1/alerts",
                [],
                ("state", OneOf("state", state ?? "open", new HashSet<string> { "open", "all" })),
                ("days", Math.Clamp(days ?? 7, 1, 30).ToString(System.Globalization.CultureInfo.InvariantCulture)),
                ("block", thing),
                ("limit", Limit(limit, 100).ToString(System.Globalization.CultureInfo.InvariantCulture))),
            cancellationToken);

    /// <summary>One alert.</summary>
    [McpServerTool(Name = "get_alert", ReadOnly = true, Idempotent = true)]
    [Description("One alert: its timeline, its measure against the rule's levels, and the rule's own part, such as the "
        + "top errors, the slow routes, or the disk. The rule's meaning and its fix are in get_alert_context.")]
    public Task<string> GetAlertAsync(
        [Description("The alert's ID.")] Guid alertId,
        CancellationToken cancellationToken = default) =>
        Read("get_alert", new() { ["alertId"] = alertId }, _ => $"/api/v1/alerts/{alertId}", cancellationToken);

    /// <summary>What surrounds an alert.</summary>
    [McpServerTool(Name = "get_alert_context", ReadOnly = true, Idempotent = true)]
    [Description("What surrounds an alert: its thing and the related ones with their health, and their warning and "
        + "error lines from an hour before.")]
    public Task<string> GetAlertContextAsync(
        [Description("The alert's ID.")] Guid alertId,
        CancellationToken cancellationToken = default) =>
        Read(
            "get_alert_context",
            new() { ["alertId"] = alertId },
            _ => $"/api/v1/alerts/{alertId}/context",
            cancellationToken);

    /// <summary>Incidents.</summary>
    [McpServerTool(Name = "list_incidents", ReadOnly = true, Idempotent = true)]
    [Description("Incidents of the last days, open and acknowledged first: alerts grouped by the things they touch.")]
    public Task<string> ListIncidentsAsync(
        [Description("open (default) or all.")] string? state = null,
        [Description("How many days back, 1 to 30; 7 when left out.")] int? days = null,
        CancellationToken cancellationToken = default) =>
        Read(
            "list_incidents",
            new() { ["state"] = state, ["days"] = days },
            _ => Route(
                "/api/v1/incidents",
                [],
                ("state", OneOf("state", state ?? "open", new HashSet<string> { "open", "all" })),
                ("days", Math.Clamp(days ?? 7, 1, 30).ToString(System.Globalization.CultureInfo.InvariantCulture)),
                ("limit", "50")),
            cancellationToken);

    /// <summary>One incident.</summary>
    [McpServerTool(Name = "get_incident", ReadOnly = true, Idempotent = true)]
    [Description("One incident: its alerts, figures, timeline, and runbooks.")]
    public Task<string> GetIncidentAsync(
        [Description("The incident's ID.")] Guid incidentId,
        CancellationToken cancellationToken = default) =>
        Read(
            "get_incident",
            new() { ["incidentId"] = incidentId },
            _ => $"/api/v1/incidents/{incidentId}",
            cancellationToken);

    /// <summary>What surrounds an incident.</summary>
    [McpServerTool(Name = "get_incident_context", ReadOnly = true, Idempotent = true)]
    [Description("What surrounds an incident: the failed path, the exception, the signals, charts, logs, and the things "
        + "with the likely cause first. Use it to find the cause.")]
    public Task<string> GetIncidentContextAsync(
        [Description("The incident's ID.")] Guid incidentId,
        CancellationToken cancellationToken = default) =>
        Read(
            "get_incident_context",
            new() { ["incidentId"] = incidentId },
            _ => $"/api/v1/incidents/{incidentId}/context",
            cancellationToken);

    /// <summary>Issues.</summary>
    [McpServerTool(Name = "list_issues", ReadOnly = true, Idempotent = true)]
    [Description("Issues: errors grouped by service, type, and function, the most errors first, with regressions.")]
    public Task<string> ListIssuesAsync(
        [Description("Only this service's issues.")] string? service = null,
        [Description(_range)] string? range = null,
        CancellationToken cancellationToken = default) =>
        Read(
            "list_issues",
            new() { ["service"] = service, ["range"] = range },
            now => Route("/api/v1/issues", [], [("service", service), ("limit", "50"), .. Window(range, now)]),
            cancellationToken);

    /// <summary>One issue.</summary>
    [McpServerTool(Name = "get_issue", ReadOnly = true, Idempotent = true)]
    [Description("One issue: its error, stack frames, routes, samples, and the log query of its errors.")]
    public Task<string> GetIssueAsync(
        [Description("The issue's ID, a number.")] long issueId,
        [Description(_range)] string? range = null,
        CancellationToken cancellationToken = default) =>
        Read(
            "get_issue",
            new() { ["issueId"] = issueId, ["range"] = range },
            now => Route("/api/v1/issues/{0}", [issueId.ToString(System.Globalization.CultureInfo.InvariantCulture)], Window(range, now)),
            cancellationToken);

    /// <summary>Log lines.</summary>
    [McpServerTool(Name = "search_logs", ReadOnly = true, Idempotent = true)]
    [Description("Log lines that match a Veyra query, newest first, such as service:checkout level>=error or "
        + "\"timeout\" host:web-01. The same budgets and refusals as Explore apply.")]
    public Task<string> SearchLogsAsync(
        [Description("The query, in Veyra's log query language.")] string query,
        [Description(_range)] string? range = null,
        [Description("At most this many lines, up to 200.")] int? limit = null,
        CancellationToken cancellationToken = default) =>
        Read(
            "search_logs",
            new() { ["query"] = query, ["range"] = range, ["limit"] = limit },
            now => Route(
                "/api/v1/logs",
                [],
                [
                    ("q", Text("query", query, 2000)),
                    ("limit", Limit(limit, 200).ToString(System.Globalization.CultureInfo.InvariantCulture)),
                    .. Window(range, now),
                ]),
            cancellationToken);

    /// <summary>Traces.</summary>
    [McpServerTool(Name = "search_traces", ReadOnly = true, Idempotent = true)]
    [Description("Traces by their root spans, worst first: duration, status, service, and span count.")]
    public Task<string> SearchTracesAsync(
        [Description("Only this service's traces.")] string? service = null,
        [Description("Only failed traces.")] bool? failed = null,
        [Description("Only traces at least this long, in milliseconds.")] double? minDurationMs = null,
        [Description("A trace query, such as http.route:/orders.")] string? query = null,
        [Description(_range)] string? range = null,
        [Description("At most this many, up to 50.")] int? limit = null,
        CancellationToken cancellationToken = default) =>
        Read(
            "search_traces",
            new()
            {
                ["service"] = service,
                ["failed"] = failed,
                ["minDurationMs"] = minDurationMs,
                ["query"] = query,
                ["range"] = range,
                ["limit"] = limit,
            },
            now => Route(
                "/api/v1/traces",
                [],
                [
                    ("service", service),
                    ("failed", failed?.ToString().ToLowerInvariant()),
                    ("minDurationMs", minDurationMs?.ToString(System.Globalization.CultureInfo.InvariantCulture)),
                    ("q", query),
                    ("order", "worst"),
                    ("limit", Limit(limit, 50).ToString(System.Globalization.CultureInfo.InvariantCulture)),
                    .. Window(range, now),
                ]),
            cancellationToken);

    /// <summary>One trace.</summary>
    [McpServerTool(Name = "get_trace", ReadOnly = true, Idempotent = true)]
    [Description("One trace with its spans, ten or more alike spans folded into one row, and N+1 findings.")]
    public Task<string> GetTraceAsync(
        [Description("The trace's ID, 32 hexadecimal characters.")] string traceId,
        CancellationToken cancellationToken = default) =>
        Read(
            "get_trace",
            new() { ["traceId"] = traceId },
            _ => Route("/api/v1/traces/{0}", [Text("traceId", traceId, 32)]),
            cancellationToken);

    /// <summary>A service's routes.</summary>
    [McpServerTool(Name = "get_service_routes", ReadOnly = true, Idempotent = true)]
    [Description("What a service's newest requests called, route by route: their statements and hosts, and N+1s.")]
    public Task<string> GetServiceRoutesAsync(
        [Description("The service's name.")] string service,
        [Description(_range)] string? range = null,
        CancellationToken cancellationToken = default) =>
        Read(
            "get_service_routes",
            new() { ["service"] = service, ["range"] = range },
            now => Route("/api/v1/traces/routes", [], [("service", Text("service", service, 200)), .. Window(range, now)]),
            cancellationToken);

    /// <summary>A service's health.</summary>
    [McpServerTool(Name = "get_service", ReadOnly = true, Idempotent = true)]
    [Description("A service's health over a window: latency, requests, errors, CPU, memory, and runtime, against the "
        + "period before.")]
    public Task<string> GetServiceAsync(
        [Description("The service's name.")] string service,
        [Description(_range)] string? range = null,
        CancellationToken cancellationToken = default) =>
        Read(
            "get_service",
            new() { ["service"] = service, ["range"] = range },
            now => Route("/api/v1/metrics/services/{0}", [Text("service", service, 200)], Window(range, now)),
            cancellationToken);

    /// <summary>A host's health.</summary>
    [McpServerTool(Name = "get_host", ReadOnly = true, Idempotent = true)]
    [Description("A host's health over a window: CPU, memory, disks, network, disk I/O, load, containers, programs.")]
    public Task<string> GetHostAsync(
        [Description("The host's name.")] string host,
        [Description(_range)] string? range = null,
        CancellationToken cancellationToken = default) =>
        Read(
            "get_host",
            new() { ["host"] = host, ["range"] = range },
            now => Route("/api/v1/metrics/hosts/{0}", [Text("host", host, 200)], Window(range, now)),
            cancellationToken);

    /// <summary>A database server's overview.</summary>
    [McpServerTool(Name = "get_database_server", ReadOnly = true, Idempotent = true)]
    [Description("A database server's overview: CPU, memory, sessions, blocking, backups, volumes, coverage, and what "
        + "needs doing. Engine is microsoft.sql_server or postgresql.")]
    public Task<string> GetDatabaseServerAsync(
        [Description("microsoft.sql_server or postgresql.")] string engine,
        [Description("The server's name.")] string server,
        [Description(_range)] string? range = null,
        CancellationToken cancellationToken = default) =>
        Read(
            "get_database_server",
            new() { ["engine"] = engine, ["server"] = server, ["range"] = range },
            now => Route(
                "/api/v1/metrics/databases/{0}/{1}/overview",
                [OneOf("engine", engine, Engines), Text("server", server, 200)],
                Window(range, now)),
            cancellationToken);

    /// <summary>One area of a database server.</summary>
    [McpServerTool(Name = "get_database_area", ReadOnly = true, Idempotent = true)]
    [Description("One area of a database server: queries (top statements), tuning (advice and indexes), waits, "
        + "blocking, backups, storage, jobs, events (errors and deadlocks), server, availability, configuration, or "
        + "live (sessions now).")]
    public Task<string> GetDatabaseAreaAsync(
        [Description("microsoft.sql_server or postgresql.")] string engine,
        [Description("The server's name.")] string server,
        [Description("The area.")] string area,
        [Description(_range)] string? range = null,
        CancellationToken cancellationToken = default) =>
        Read(
            "get_database_area",
            new() { ["engine"] = engine, ["server"] = server, ["area"] = area, ["range"] = range },
            now => Route(
                "/api/v1/metrics/databases/{0}/{1}/{2}",
                [OneOf("engine", engine, Engines), Text("server", server, 200), OneOf("area", area, DatabaseAreas)],
                Window(range, now)),
            cancellationToken);

    /// <summary>One statement.</summary>
    [McpServerTool(Name = "get_database_statement", ReadOnly = true, Idempotent = true)]
    [Description("One statement of a database server by its query hash: its runs, time, reads, waits, and plans.")]
    public Task<string> GetDatabaseStatementAsync(
        [Description("microsoft.sql_server or postgresql.")] string engine,
        [Description("The server's name.")] string server,
        [Description("The statement's query hash, as get_database_area queries lists it.")] string queryHash,
        [Description(_range)] string? range = null,
        CancellationToken cancellationToken = default) =>
        Read(
            "get_database_statement",
            new() { ["engine"] = engine, ["server"] = server, ["queryHash"] = queryHash, ["range"] = range },
            now => Route(
                "/api/v1/metrics/databases/{0}/{1}/queries/{2}",
                [OneOf("engine", engine, Engines), Text("server", server, 200), Text("queryHash", queryHash, 100)],
                Window(range, now)),
            cancellationToken);

    /// <summary>One plan.</summary>
    [McpServerTool(Name = "get_query_plan", ReadOnly = true, Idempotent = true)]
    [Description("One query plan of a SQL Server by its plan hash, with the tuning advisor's findings.")]
    public Task<string> GetQueryPlanAsync(
        [Description("microsoft.sql_server or postgresql.")] string engine,
        [Description("The server's name.")] string server,
        [Description("The plan hash.")] string planHash,
        CancellationToken cancellationToken = default) =>
        Read(
            "get_query_plan",
            new() { ["engine"] = engine, ["server"] = server, ["planHash"] = planHash },
            _ => Route(
                "/api/v1/metrics/databases/{0}/{1}/plans/{2}",
                [OneOf("engine", engine, Engines), Text("server", server, 200), Text("planHash", planHash, 100)]),
            cancellationToken);

    /// <summary>Metric names.</summary>
    [McpServerTool(Name = "list_metrics", ReadOnly = true, Idempotent = true)]
    [Description("Names of the metrics seen in a window, for get_metric_chart.")]
    public Task<string> ListMetricsAsync(
        [Description("Part of a name to look for.")] string? search = null,
        [Description(_range)] string? range = null,
        CancellationToken cancellationToken = default) =>
        Read(
            "list_metrics",
            new() { ["search"] = search, ["range"] = range },
            now => Route("/api/v1/metrics/names", [], [("search", search), .. Window(range, now)]),
            cancellationToken);

    /// <summary>One metric over time.</summary>
    [McpServerTool(Name = "get_metric_chart", ReadOnly = true, Idempotent = true)]
    [Description("One metric over a window as lines, optionally split by an attribute such as host.name.")]
    public Task<string> GetMetricChartAsync(
        [Description("The metric's name.")] string name,
        [Description("An attribute to split the lines by.")] string? split = null,
        [Description(_range)] string? range = null,
        CancellationToken cancellationToken = default) =>
        Read(
            "get_metric_chart",
            new() { ["name"] = name, ["split"] = split, ["range"] = range },
            now => Route("/api/v1/metrics/chart", [], [("name", Text("name", name, 300)), ("split", split), .. Window(range, now)]),
            cancellationToken);

    /// <summary>Advice.</summary>
    [McpServerTool(Name = "list_advice", ReadOnly = true, Idempotent = true)]
    [Description("Advice: advice alerts, N+1 queries, SQL Server findings, and tuning, overall or for one thing.")]
    public Task<string> ListAdviceAsync(
        [Description("Only advice about this thing, as kind:name.")] string? thing = null,
        CancellationToken cancellationToken = default) =>
        Read(
            "list_advice",
            new() { ["thing"] = thing },
            _ => Route("/api/v1/advice", [], ("thing", thing), ("limit", "100")),
            cancellationToken);

    /// <summary>Dependencies.</summary>
    [McpServerTool(Name = "get_dependencies", ReadOnly = true, Idempotent = true)]
    [Description("Who calls whom, with health and calls. With focus, one thing's hops and what would break if it "
        + "failed (its blast radius).")]
    public Task<string> GetDependenciesAsync(
        [Description("A thing to focus on, as kind:environment:name, such as service:production:checkout.")] string? focus = null,
        [Description(_range)] string? range = null,
        CancellationToken cancellationToken = default) =>
        Read(
            "get_dependencies",
            new() { ["focus"] = focus, ["range"] = range },
            now => Route("/api/v1/topology", [], [("focus", focus), .. Window(range, now)]),
            cancellationToken);

    /// <summary>Jobs.</summary>
    [McpServerTool(Name = "list_jobs", ReadOnly = true, Idempotent = true)]
    [Description("Jobs from traces and SQL Server Agent, failing first, with their last run.")]
    public Task<string> ListJobsAsync(
        [Description("failing to see only failing jobs.")] string? status = null,
        [Description(_range)] string? range = null,
        CancellationToken cancellationToken = default) =>
        Read(
            "list_jobs",
            new() { ["status"] = status, ["range"] = range },
            now => Route("/api/v1/jobs", [], [("status", status), .. Window(range ?? "24h", now)]),
            cancellationToken);

    /// <summary>One job.</summary>
    [McpServerTool(Name = "get_job", ReadOnly = true, Idempotent = true)]
    [Description("One job: its figures, durations, and runs of the window with steps, records, and retries.")]
    public Task<string> GetJobAsync(
        [Description("The job's ID, as list_jobs gives it.")] string jobId,
        [Description(_range)] string? range = null,
        CancellationToken cancellationToken = default) =>
        Read(
            "get_job",
            new() { ["jobId"] = jobId, ["range"] = range },
            now => Route("/api/v1/jobs/{0}", [Text("jobId", jobId, 300)], Window(range ?? "24h", now)),
            cancellationToken);

    /// <summary>Uptime checks.</summary>
    [McpServerTool(Name = "list_uptime_checks", ReadOnly = true, Idempotent = true)]
    [Description("Uptime checks, down first, with their uptime over the window.")]
    public Task<string> ListUptimeChecksAsync(
        [Description(_range)] string? range = null,
        CancellationToken cancellationToken = default) =>
        Read(
            "list_uptime_checks",
            new() { ["range"] = range },
            now => Route("/api/v1/uptime/checks", [], Window(range ?? "24h", now)),
            cancellationToken);

    /// <summary>One uptime check.</summary>
    [McpServerTool(Name = "get_uptime_check", ReadOnly = true, Idempotent = true)]
    [Description("One uptime check with its uptime and response time over the window.")]
    public Task<string> GetUptimeCheckAsync(
        [Description("The check's ID.")] Guid checkId,
        [Description(_range)] string? range = null,
        CancellationToken cancellationToken = default) =>
        Read(
            "get_uptime_check",
            new() { ["checkId"] = checkId, ["range"] = range },
            now => Route("/api/v1/uptime/checks/{0}", [checkId.ToString()], Window(range ?? "24h", now)),
            cancellationToken);

    /// <summary>Source code around a frame.</summary>
    [McpServerTool(Name = "get_code", ReadOnly = true, Idempotent = true)]
    [Description("The lines of a service's code around a stack frame, read from its repository. Only keys an Admin "
        + "allowed source code may read it.")]
    public Task<string> GetCodeAsync(
        [Description("The service.")] string service,
        [Description("The file, as the stack frame names it.")] string file,
        [Description("The line.")] int line,
        CancellationToken cancellationToken = default) =>
        Read(
            "get_code",
            new() { ["service"] = service, ["file"] = file, ["line"] = line },
            _ => Route(
                "/api/v1/code",
                [],
                ("service", Text("service", service, 200)),
                ("file", Text("file", file, 500)),
                ("line", Math.Max(1, line).ToString(System.Globalization.CultureInfo.InvariantCulture))),
            cancellationToken);

    private Task<string> Read(
        string tool,
        Dictionary<string, object?> arguments,
        Func<DateTimeOffset, string> routeOf,
        CancellationToken cancellationToken) =>
        reader.ReadAsync(tool, arguments, routeOf, cancellationToken);
}
