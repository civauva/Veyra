using System.Text.RegularExpressions;
using Veyra.Agents.Collector;
using Veyra.Agents.Integrations;
using Veyra.Agents.Probes;
using Veyra.Agents.SqlServers;
using YamlDotNet.RepresentationModel;

namespace Veyra.Agents.Tests.Collector;

/// <summary>
/// What ADR 0028 adds to an agent's configuration: connections, modules, template versions, and probes.
/// </summary>
public partial class CollectorConfigIntegrationTests
{
    private static readonly AgentConnection _connection = new(new Uri("http://veyra:8080"), "vyk_agentkey");

    private static readonly SqlServer _prod = new(
        Id: new Guid("0195a000-0000-7000-8000-000000000001"),
        Name: "sql-prod-01",
        Address: "10.0.0.5",
        Port: 1433,
        Environment: "production",
        AgentId: Guid.Empty,
        Login: "veyra_monitor",
        Encryption: SqlServerEncryption.Required,
        CreatedAt: DateTimeOffset.UnixEpoch,
        ChangedAt: DateTimeOffset.UnixEpoch);

    private static readonly string _suffix = CollectorConfig.ComponentSuffix(_prod.Id);

    [Fact]
    public void Build_NamedInstance_ConnectsThroughTheBrowserWithoutAPort()
    {
        var server = _prod with { Address = "sql01.corp.local", Instance = "SQLEXPRESS" };

        var root = Parse(CollectorConfig.Build(_connection, [new SqlServerTarget(server, "s3cret")]));

        Assert.Equal(
            "sqlserver://veyra_monitor:s3cret@sql01.corp.local/SQLEXPRESS?encrypt=true&TrustServerCertificate=false" +
            "&app+name=veyra-collector&database=master",
            Scalar(root, "receivers", $"sqlserver/{_suffix}", "datasource"));
        Assert.Equal(
            Scalar(root, "receivers", $"sqlserver/{_suffix}", "datasource"),
            Scalar(root, "receivers", $"sqlquery/live/{_suffix}", "datasource"));
    }

    [Fact]
    public void Build_WindowsNtlm_SendsTheDomainLoginEscaped()
    {
        var server = _prod with { Authentication = SqlServerAuthentication.Ntlm, Login = @"CORP\veyra" };

        var root = Parse(CollectorConfig.Build(_connection, [new SqlServerTarget(server, "p@ss")]));

        Assert.StartsWith(
            "sqlserver://CORP%5Cveyra:p%40ss@10.0.0.5:1433?",
            Scalar(root, "receivers", $"sqlquery/{_suffix}", "datasource"),
            StringComparison.Ordinal);
    }

    [Fact]
    public void Build_IntegratedWindows_LeavesOutTheLoginAndPassword()
    {
        var server = _prod with { Authentication = SqlServerAuthentication.Integrated, Login = "" };

        var root = Parse(CollectorConfig.Build(_connection, [new SqlServerTarget(server, "")]));

        Assert.Equal(
            "sqlserver://10.0.0.5:1433?encrypt=true&TrustServerCertificate=false&app+name=veyra-collector" +
            "&database=master",
            Scalar(root, "receivers", $"sqlserver/{_suffix}", "datasource"));
    }

    [Fact]
    public void Build_EveryModuleAtItsDefault_IsTheTemplateWordForWord()
    {
        var defaults = CollectorConfig.Build(_connection, [new SqlServerTarget(_prod, "a")]);

        var chosen = CollectorConfig.Build(
            _connection,
            [new SqlServerTarget(_prod with { Modules = SqlServerModules.Defaults() }, "a")]);

        Assert.Equal(defaults, chosen);
        Assert.Contains("collection_interval: 15s", defaults, StringComparison.Ordinal);
    }

    [Fact]
    public void Build_PreviousVersion_ReadsWithItsTemplate()
    {
        var current = CollectorConfig.Build(_connection, [new SqlServerTarget(_prod, "a")]);

        var previous = CollectorConfig.Build(
            _connection,
            [new SqlServerTarget(_prod with { TemplateVersion = SqlServerTemplates.Previous.Version }, "a")]);

        // 0.3.2 removes the parameter values from plans before they leave (VEY-126); 0.3.1 sent them as they came. The
        // processor is shared, so it is defined either way; only the current version's pipeline uses it.
        var pipeline = $"logs/live/{_suffix}";
        Assert.NotEqual(current, previous);
        Assert.Contains("transform/plans", Sequence(Parse(current), "service", "pipelines", pipeline, "processors"));
        Assert.DoesNotContain(
            "transform/plans",
            Sequence(Parse(previous), "service", "pipelines", pipeline, "processors"));
    }

    [Fact]
    public void Build_Plans_LeaveWithoutTheValuesTheyWereCompiledWith()
    {
        var root = Parse(CollectorConfig.Build(_connection, [new SqlServerTarget(_prod, "a")]));

        // A cached plan carries the values it was compiled with, such as an e-mail address a statement filtered by.
        // The agent replaces them before sending, so they never leave the network (VEY-126); names and types stay.
        Assert.Contains("transform/plans", Sequence(root, "service", "pipelines", $"logs/live/{_suffix}", "processors"));
        var statements = string.Join(
            '\n',
            ((YamlSequenceNode)Node(root, "processors", "transform/plans", "log_statements")).Children
                .Cast<YamlMappingNode>()
                .SelectMany(entry => ((YamlSequenceNode)entry["statements"]).Children)
                .Select(statement => ((YamlScalarNode)statement).Value));
        Assert.Contains("ParameterCompiledValue=\\\"(removed)\\\"", statements, StringComparison.Ordinal);
        Assert.Contains("ParameterRuntimeValue=\\\"(removed)\\\"", statements, StringComparison.Ordinal);
        Assert.Contains("attributes[\"veyra_record\"] == \"sqlserver.plan\"", statements, StringComparison.Ordinal);
    }

    [Fact]
    public void Build_ServerKeepsPlanValues_SendsItsPlansAsTheyAre()
    {
        var root = Parse(CollectorConfig.Build(_connection, [new SqlServerTarget(_prod with { KeepPlanValues = true }, "a")]));

        // A DBA may keep the values for a parameter-sniffing case (VEY-163): that server's plans skip the step.
        Assert.DoesNotContain(
            "transform/plans",
            Sequence(root, "service", "pipelines", $"logs/live/{_suffix}", "processors"));
        Assert.Contains("resource/" + _suffix, Sequence(root, "service", "pipelines", $"logs/live/{_suffix}", "processors"));
    }

    [Fact]
    public void Build_IndexesRead_ReadsOnlyTablesAndViewsAndGathersItsRowsFirst()
    {
        var root = Parse(CollectorConfig.Build(_connection, [new SqlServerTarget(_prod, "a")]));

        var sql = Scalar(
            (YamlMappingNode)((YamlSequenceNode)((YamlMappingNode)((YamlMappingNode)root["receivers"])
                [$"sqlquery/indexes/{_suffix}"])["queries"]).Children[0],
            "sql");

        // A table-valued function's table is listed in sys.indexes, and the usage functions refuse it (Msg 5238). An
        // error after the first row is lost by the receiver, so every row waits until the batch has read them all.
        Assert.Equal(2, sql.Split("AND o.type IN (''U'', ''V'')").Length - 1);
        Assert.Contains("INSERT #indexes EXEC sp_executesql", sql, StringComparison.Ordinal);
        Assert.Contains("THROW;", sql, StringComparison.Ordinal);
        Assert.EndsWith("SELECT * FROM #indexes;", sql, StringComparison.Ordinal);
    }

    [Fact]
    public void Build_Events_MarkTheSecurityRecordsOfTheAgentsOwnSessions()
    {
        var text = CollectorConfig.Build(_connection, [new SqlServerTarget(_prod, "a")]);
        var events = EventsQuery(text);

        // A record counts as the agent's own only when its session is one of the agent's and logged in at that moment,
        // so a reused session ID never hides another login's failure.
        Assert.Contains("data[@name=\"session_id\"]", events, StringComparison.Ordinal);
        Assert.Contains("program_name = N'veyra-collector'", events, StringComparison.Ordinal);
        Assert.Contains("login_time", events, StringComparison.Ordinal);
        var columns = (YamlSequenceNode)((YamlMappingNode)((YamlSequenceNode)EventsEntry(text)["logs"]).Children[0])
            ["attribute_columns"];
        Assert.Contains("own", columns.Children.Select(child => ((YamlScalarNode)child).Value));
    }

    [Fact]
    public void Build_PreviousVersionAtTheDefaults_ReadsAtTheIntervalsTheServerShows()
    {
        var server = _prod with { TemplateVersion = SqlServerTemplates.Previous.Version };

        var root = Parse(CollectorConfig.Build(_connection, [new SqlServerTarget(server, "a")]));

        // The module's default is 30 seconds, and 0.3.0 reads the live view at it, as the server says.
        Assert.Equal("30s", Scalar(root, "receivers", $"sqlquery/live/{_suffix}", "collection_interval"));
        Assert.Equal("15s", Scalar(root, "receivers", $"sqlserver/{_suffix}", "collection_interval"));
    }

    [Fact]
    public void Build_PreviousVersionAtTenSeconds_ReadsTheLiveViewEveryTenSeconds()
    {
        var server = _prod with
        {
            TemplateVersion = SqlServerTemplates.Previous.Version,
            Modules = With("activity", enabled: true, seconds: 10),
        };

        var root = Parse(CollectorConfig.Build(_connection, [new SqlServerTarget(server, "a")]));

        Assert.Equal("10s", Scalar(root, "receivers", $"sqlquery/live/{_suffix}", "collection_interval"));
    }

    [Fact]
    public void Build_ModuleSwitchedOff_LeavesOutItsReceiversAndPipelineEntries()
    {
        var server = _prod with { Modules = With("activity", enabled: false) };

        var root = Parse(CollectorConfig.Build(_connection, [new SqlServerTarget(server, "a")]));

        Assert.DoesNotContain($"sqlquery/live/{_suffix}", Keys(root, "receivers"));
        Assert.DoesNotContain(
            $"sqlquery/live/{_suffix}",
            Sequence(root, "service", "pipelines", $"logs/live/{_suffix}", "receivers"));
        Assert.Contains($"sqlquery/plans/{_suffix}", Keys(root, "receivers"));
        AssertEveryPipelineReceiverExists(root);
    }

    [Fact]
    public void Build_StorageSwitchedOff_KeepsReadingThePermissions()
    {
        var server = _prod with { Modules = With("storage", enabled: false) };

        var root = Parse(CollectorConfig.Build(_connection, [new SqlServerTarget(server, "a")]));

        var queries = (YamlSequenceNode)Node(root, "receivers", $"sqlquery/storage/{_suffix}", "queries");
        var sql = Assert.Single(queries.Children.Cast<YamlMappingNode>(), _ => true)["sql"];
        Assert.Contains("veyra-agent: permissions", ((YamlScalarNode)sql).Value, StringComparison.Ordinal);
        Assert.Equal("5m", Scalar(root, "receivers", $"sqlquery/storage/{_suffix}", "collection_interval"));
    }

    [Fact]
    public void Build_CoreAtThirtySeconds_KeepsEachReceiversRatio()
    {
        var server = _prod with { Modules = With("core", enabled: true, seconds: 30) };

        var root = Parse(CollectorConfig.Build(_connection, [new SqlServerTarget(server, "a")]));

        Assert.Equal("30s", Scalar(root, "receivers", $"sqlserver/{_suffix}", "collection_interval"));
        Assert.Equal("2m", Scalar(root, "receivers", $"sqlquery/{_suffix}", "collection_interval"));
        Assert.Equal("2m", Scalar(root, "receivers", $"sqlquery/server/{_suffix}", "collection_interval"));
        Assert.Equal("30s", Scalar(root, "receivers", $"sqlquery/live/{_suffix}", "collection_interval"));
    }

    [Fact]
    public void Build_QueriesEveryHour_ReadsPlansAndQueryStoreHourly()
    {
        var server = _prod with { Modules = With("queries", enabled: true, seconds: 3600) };

        var root = Parse(CollectorConfig.Build(_connection, [new SqlServerTarget(server, "a")]));

        Assert.Equal("1h", Scalar(root, "receivers", $"sqlquery/plans/{_suffix}", "collection_interval"));
        Assert.Equal("1h", Scalar(root, "receivers", $"sqlquery/querystore/{_suffix}", "collection_interval"));
    }

    [Fact]
    public void Build_ProbeWithoutServers_AddsItsReceiverAndPipelineWithEverythingItNeeds()
    {
        var probe = new ProbeTarget(
            new Guid("0195a000-0000-7000-8000-0000000000aa"),
            _prod.Connection with { Address = "sql-new.corp.local" },
            "s3cret");
        var id = CollectorConfig.ComponentSuffix(probe.Id);

        var text = CollectorConfig.Build(_connection, [], probes: [probe]);
        var root = Parse(text);

        Assert.Equal([$"sqlquery/probe/{id}"], Keys(root, "receivers"));
        Assert.Equal([$"logs/probe/{id}"], Keys(root, "service", "pipelines"));
        Assert.Equal(
            ["memory_limiter", "batch/live"],
            Sequence(root, "service", "pipelines", $"logs/probe/{id}", "processors"));
        Assert.Equal(["otlphttp"], Sequence(root, "service", "pipelines", $"logs/probe/{id}", "exporters"));
        Assert.StartsWith(
            "sqlserver://veyra_monitor:s3cret@sql-new.corp.local:1433?",
            Scalar(root, "receivers", $"sqlquery/probe/{id}", "datasource"),
            StringComparison.Ordinal);
        Assert.Contains($"'{id}' AS probe", text, StringComparison.Ordinal);
        Assert.Equal("5s", Scalar(root, "receivers", $"sqlquery/probe/{id}", "collection_interval"));
        Assert.DoesNotContain("${env:", text, StringComparison.Ordinal);
        AssertEveryPipelineProcessorExists(root);
        AssertEveryPipelineReceiverExists(root);
    }

    [Fact]
    public void Build_ProbeBesideAServer_KeepsTheServersReadsAsTheyWere()
    {
        var probe = new ProbeTarget(Guid.CreateVersion7(), _prod.Connection, "s3cret");

        var without = Parse(CollectorConfig.Build(_connection, [new SqlServerTarget(_prod, "a")]));
        var with = Parse(CollectorConfig.Build(_connection, [new SqlServerTarget(_prod, "a")], probes: [probe]));

        Assert.Equal(
            Keys(without, "receivers").Append($"sqlquery/probe/{CollectorConfig.ComponentSuffix(probe.Id)}"),
            Keys(with, "receivers"));
        Assert.Equal(Keys(without, "processors"), Keys(with, "processors"));
    }

    [Fact]
    public void Reads_StorageOff_ListsThePermissionsReadAndNoOtherStorageRead()
    {
        var reads = CollectorConfig.Reads(_prod with { Modules = With("storage", enabled: false) });

        Assert.Equal(["permissions"], reads.Where(read => read.Module == "storage").Select(read => read.Name));
        Assert.Contains(reads, read => read.Name == "statement statistics" && read.Module == "core");
        Assert.Contains(reads, read => read.Name == "sessions" && read.Module == "activity");
    }

    [Fact]
    public void MetricModules_TemplateMetrics_BelongToTheModuleOfTheirReceiver()
    {
        var modules = CollectorConfig.MetricModules(_prod);

        Assert.Equal("storage", modules["sqlserver.file.size"]);
        Assert.Equal("jobs", modules["sqlserver.agent.job.running"]);
        Assert.Equal("core", modules["sqlserver.statement.elapsed"]);
        Assert.Equal("storage", modules["sqlserver.login.permission.missing"]);
    }

    [Fact]
    public void Templates_CurrentAndPrevious_StateTheirVersionCollectorAndSqlServer()
    {
        Assert.Equal("0.3.2", SqlServerTemplates.Current.Version);
        Assert.Equal("0.3.1", SqlServerTemplates.Previous.Version);
        Assert.Equal("otelcol-contrib 0.140", SqlServerTemplates.Current.CollectorCompatibility);
        Assert.Equal("SQL Server 2019", SqlServerTemplates.Current.MinimumSqlServer);
        Assert.Null(SqlServerTemplates.Find("0.0.9"));
        Assert.Same(SqlServerTemplates.Previous, SqlServerTemplates.Resolve("0.0.9"));
        Assert.Same(SqlServerTemplates.Current, SqlServerTemplates.Resolve(null));
    }

    [Fact]
    public void Modules_EveryTemplateReceiver_BelongsToAModuleWhoseDefaultIsItsFirstReceiversInterval()
    {
        foreach (var template in new[] { SqlServerTemplates.Current, SqlServerTemplates.Previous })
        {
            var receivers = (YamlMappingNode)template.Root["receivers"];

            foreach (var (name, _) in receivers.Children)
            {
                Assert.True(SqlServerModules.Names(((YamlScalarNode)name).Value!), $"{name} has no module.");
            }
        }

        // The previous version may read at other intervals; a server's choice scales from its own (VEY-96).
        var current = (YamlMappingNode)SqlServerTemplates.Current.Root["receivers"];

        foreach (var module in SqlServerModules.All)
        {
            var first = module.Receivers
                .Select(receiver => new YamlScalarNode(receiver))
                .First(current.Children.ContainsKey);
            var interval = ((YamlScalarNode)((YamlMappingNode)current[first])["collection_interval"]).Value!;

            Assert.Equal(module.DefaultIntervalSeconds, Seconds(interval));
            Assert.Contains(module.DefaultIntervalSeconds, module.Choices);
        }
    }

    [Fact]
    public void Template_EveryRead_GivesWayToTheServersOwnWork()
    {
        var receivers = (YamlMappingNode)SqlServerTemplates.Current.Root["receivers"];
        var queries = receivers.Children.Values
            .Cast<YamlMappingNode>()
            .Where(receiver => receiver.Children.ContainsKey(new YamlScalarNode("queries")))
            .SelectMany(receiver => ((YamlSequenceNode)receiver["queries"]).Children.Cast<YamlMappingNode>())
            .Select(query => ((YamlScalarNode)query["sql"]).Value!)
            .ToList();

        Assert.NotEmpty(queries);
        Assert.All(queries, sql =>
        {
            // A read takes no shared locks, waits at most five seconds for any other, and is the one SQL Server ends
            // in a deadlock (VEY-96).
            Assert.Matches(Guards(), sql);
        });
    }

    [Fact]
    public void Template_EveryMetricsReceiver_GivesUpBeforeItsNextRead()
    {
        var receivers = (YamlMappingNode)SqlServerTemplates.Current.Root["receivers"];

        foreach (var (name, body) in receivers.Children)
        {
            var receiver = (YamlMappingNode)body;
            var sends = receiver.Children.TryGetValue(new YamlScalarNode("queries"), out var queries)
                ? ((YamlSequenceNode)queries).Children.Cast<YamlMappingNode>()
                    .Any(query => query.Children.ContainsKey(new YamlScalarNode("metrics")))
                : true;

            if (!sends)
            {
                continue;
            }

            // The Collector ends a metrics read at its timeout; logs reads have none, and rely on the lock timeout.
            Assert.True(receiver.Children.ContainsKey(new YamlScalarNode("timeout")), $"{name} has no timeout.");
            Assert.True(
                Seconds(((YamlScalarNode)receiver["timeout"]).Value!)
                    < Seconds(((YamlScalarNode)receiver["collection_interval"]).Value!),
                $"{name} may still read when its next read is due.");
        }
    }

    [Fact]
    public void Probe_PermissionsItChecks_AreThoseTheTemplatesCheck()
    {
        var root = Directory.GetParent(AppContext.BaseDirectory)!;

        while (!Directory.Exists(Path.Combine(root.FullName, "integrations", "sqlserver")))
        {
            root = root.Parent!;
        }

        var folder = Path.Combine(root.FullName, "integrations", "sqlserver");
        var probe = File.ReadAllText(Path.Combine(folder, "probe.yaml"));
        var server = PermissionsQuery(File.ReadAllText(Path.Combine(folder, "collector.yaml")));
        var azure = PermissionsQuery(File.ReadAllText(Path.Combine(folder, "azure-sql-database.yaml")));

        Assert.Equal(
            Permissions(server).Concat(Permissions(azure)).Order(StringComparer.Ordinal),
            Permissions(probe).Order(StringComparer.Ordinal));
    }

    private static List<SqlServerModuleChoice> With(string id, bool enabled, int? seconds = null) =>
        SqlServerModules.Defaults()
            .Select(choice => choice.Id == id
                ? choice with { Enabled = enabled, IntervalSeconds = seconds ?? choice.IntervalSeconds }
                : choice)
            .ToList();

    private static int Seconds(string interval) =>
        int.Parse(interval[..^1], System.Globalization.CultureInfo.InvariantCulture)
        * (interval[^1] switch { 'm' => 60, 'h' => 3600, _ => 1 });

    private static string PermissionsQuery(string template)
    {
        var start = template.IndexOf("veyra-agent: permissions", StringComparison.Ordinal);

        return template[start..template.IndexOf("AS p(permission", start, StringComparison.Ordinal)];
    }

    private static IEnumerable<string> Permissions(string sql) =>
        PermissionLiteral().Matches(sql).Select(match => match.Groups["name"].Value);

    [GeneratedRegex(
        @"^/\* veyra-agent: [^*]+\*/ SET NOCOUNT ON; SET LOCK_TIMEOUT 5000; SET DEADLOCK_PRIORITY LOW; "
        + "SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED;")]
    private static partial Regex Guards();

    [GeneratedRegex(@"\(N'(?<name>[^']+)'")]
    private static partial Regex PermissionLiteral();

    private static List<string> Keys(YamlMappingNode root, params string[] path) =>
        ((YamlMappingNode)Node(root, path)).Children.Keys.Select(key => ((YamlScalarNode)key).Value!).ToList();

    private static void AssertEveryPipelineProcessorExists(YamlMappingNode root)
    {
        var processors = Keys(root, "processors").ToHashSet(StringComparer.Ordinal);

        foreach (var (_, pipeline) in ((YamlMappingNode)Node(root, "service", "pipelines")).Children)
        {
            foreach (var processor in ((YamlSequenceNode)((YamlMappingNode)pipeline)["processors"]).Children)
            {
                Assert.Contains(((YamlScalarNode)processor).Value!, processors);
            }
        }
    }

    private static void AssertEveryPipelineReceiverExists(YamlMappingNode root)
    {
        var receivers = Keys(root, "receivers").ToHashSet(StringComparer.Ordinal);

        foreach (var (_, pipeline) in ((YamlMappingNode)Node(root, "service", "pipelines")).Children)
        {
            foreach (var receiver in ((YamlSequenceNode)((YamlMappingNode)pipeline)["receivers"]).Children)
            {
                Assert.Contains(((YamlScalarNode)receiver).Value!, receivers);
            }
        }
    }

    private static YamlMappingNode Parse(string text)
    {
        var stream = new YamlStream();
        stream.Load(new StringReader(text));

        return (YamlMappingNode)stream.Documents[0].RootNode;
    }

    // The query of system_health's events other than deadlocks, which the agent reads every minute.
    private static YamlMappingNode EventsEntry(string text)
    {
        var queries = (YamlSequenceNode)Node(Parse(text), "receivers", $"sqlquery/events/{_suffix}", "queries");

        return queries.Children
            .Cast<YamlMappingNode>()
            .Single(query => (((YamlScalarNode)query["sql"]).Value ?? "")
                .Contains("veyra-agent: events", StringComparison.Ordinal));
    }

    private static string EventsQuery(string text) => ((YamlScalarNode)EventsEntry(text)["sql"]).Value ?? "";

    private static YamlNode Node(YamlMappingNode root, params string[] path) =>
        path.Aggregate((YamlNode)root, (node, key) => ((YamlMappingNode)node)[key]);

    private static string Scalar(YamlMappingNode root, params string[] path) =>
        ((YamlScalarNode)Node(root, path)).Value ?? "";

    private static string[] Sequence(YamlMappingNode root, params string[] path) =>
        ((YamlSequenceNode)Node(root, path)).Children.Select(child => ((YamlScalarNode)child).Value ?? "").ToArray();
}
