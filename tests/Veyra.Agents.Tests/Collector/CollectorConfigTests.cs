using System.Text.RegularExpressions;
using Veyra.Agents.Collector;
using Veyra.Agents.Integrations;
using Veyra.Agents.SqlServers;
using Veyra.Core.Telemetry;
using YamlDotNet.RepresentationModel;

namespace Veyra.Agents.Tests.Collector;

public class CollectorConfigTests
{
    private static readonly AgentConnection _connection = new(new Uri("http://veyra:8080"), "vyk_agentkey");

    private static readonly SqlServer _prod = Server(
        new Guid("0195a000-0000-7000-8000-000000000001"),
        "sql-prod-01",
        "10.0.0.5",
        SqlServerEncryption.Required);

    private static readonly SqlServer _test = Server(
        new Guid("0195a000-0000-7000-8000-000000000002"),
        "sql-test-01",
        "sqltest.internal",
        SqlServerEncryption.TrustServerCertificate);

    [Fact]
    public void Build_OneServer_FillsInEveryValue()
    {
        var text = CollectorConfig.Build(_connection, [new SqlServerTarget(_prod, "s3cret")]);

        Assert.DoesNotContain("${env:", text, StringComparison.Ordinal);

        var root = Parse(text);
        var suffix = CollectorConfig.ComponentSuffix(_prod.Id);
        var datasource = Scalar(root, "receivers", $"sqlserver/{suffix}", "datasource");
        Assert.Equal(
            "sqlserver://veyra_monitor:s3cret@10.0.0.5:1433?encrypt=true&TrustServerCertificate=false" +
            "&app+name=veyra-collector&database=master",
            datasource);
        Assert.Equal(datasource, Scalar(root, "receivers", $"sqlquery/{suffix}", "datasource"));
        Assert.Equal("http://veyra:8080", Scalar(root, "exporters", "otlphttp", "endpoint"));
        Assert.Equal("Bearer vyk_agentkey", Scalar(root, "exporters", "otlphttp", "headers", "Authorization"));
    }

    [Fact]
    public void Build_OneServer_NamesTheServerAndItsEnvironment()
    {
        var root = Parse(CollectorConfig.Build(_connection, [new SqlServerTarget(_prod, "s3cret")]));

        var attributes = (YamlSequenceNode)Node(
            root,
            "processors",
            $"resource/{CollectorConfig.ComponentSuffix(_prod.Id)}",
            "attributes");
        var values = attributes.Children
            .Cast<YamlMappingNode>()
            .ToDictionary(attribute => Text(attribute, "key"), attribute => Text(attribute, "value"));

        Assert.Equal("microsoft.sql_server", values["db.system.name"]);
        Assert.Equal("sql-prod-01", values["server.address"]);
        Assert.Equal("production", values["deployment.environment.name"]);
    }

    [Fact]
    public void Build_TwoServers_GivesEachItsOwnReceiversAndPipelines()
    {
        var root = Parse(CollectorConfig.Build(
            _connection,
            [new SqlServerTarget(_prod, "a"), new SqlServerTarget(_test, "b")]));

        var prod = CollectorConfig.ComponentSuffix(_prod.Id);
        var test = CollectorConfig.ComponentSuffix(_test.Id);
        var pipelines = (YamlMappingNode)Node(root, "service", "pipelines");

        Assert.Equal(
            [
                $"metrics/{prod}",
                $"metrics/queries/{prod}",
                $"logs/live/{prod}",
                $"metrics/{test}",
                $"metrics/queries/{test}",
                $"logs/live/{test}",
            ],
            pipelines.Children.Keys.Select(key => ((YamlScalarNode)key).Value));
        Assert.Equal([$"sqlserver/{test}"], Sequence(root, "service", "pipelines", $"metrics/{test}", "receivers"));
        Assert.Equal(
            ["memory_limiter", "filter/connection-only", $"resource/{test}", "batch"],
            Sequence(root, "service", "pipelines", $"metrics/{test}", "processors"));
        Assert.Equal(
            [$"sqlquery/{test}", $"sqlquery/storage/{test}", $"sqlquery/server/{test}", $"sqlquery/jobs/{test}"],
            Sequence(root, "service", "pipelines", $"metrics/queries/{test}", "receivers"));
        Assert.Equal(
            ["memory_limiter", "cumulativetodelta/statements", $"resource/{test}", "batch"],
            Sequence(root, "service", "pipelines", $"metrics/queries/{test}", "processors"));
        Assert.Equal(
            [
                $"sqlquery/{test}",
                $"sqlquery/live/{test}",
                $"sqlquery/plans/{test}",
                $"sqlquery/events/{test}",
                $"sqlquery/querystore/{test}",
                $"sqlquery/indexes/{test}",
                $"sqlquery/jobs/{test}",
                $"sqlquery/config/{test}",
                $"sqlquery/backups/{test}",
            ],
            Sequence(root, "service", "pipelines", $"logs/live/{test}", "receivers"));
        Assert.Equal(
            ["memory_limiter", "transform/plans", $"resource/{test}", "batch/live"],
            Sequence(root, "service", "pipelines", $"logs/live/{test}", "processors"));
        Assert.Equal(["otlphttp"], Sequence(root, "service", "pipelines", $"logs/live/{test}", "exporters"));
        Assert.Contains("@sqltest.internal:1433?", Scalar(root, "receivers", $"sqlquery/live/{test}", "datasource"));
        Assert.Contains("@sqltest.internal:1433?", Scalar(root, "receivers", $"sqlserver/{test}", "datasource"));
    }

    [Fact]
    public void Build_PasswordWithSpecialCharacters_IsEscapedSoNeitherTheUrlNorTheCollectorReadsIt()
    {
        var text = CollectorConfig.Build(_connection, [new SqlServerTarget(_prod, "p@ss:w$rd/1&x=${env:HOME}")]);

        var datasource = Scalar(
            Parse(text),
            "receivers",
            $"sqlserver/{CollectorConfig.ComponentSuffix(_prod.Id)}",
            "datasource");

        Assert.StartsWith("sqlserver://veyra_monitor:p%40ss%3Aw%24rd%2F1%26x%3D%24%7Benv%3AHOME%7D@", datasource);
        Assert.DoesNotContain("${env:", text, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData(SqlServerEncryption.Required, "encrypt=true&TrustServerCertificate=false")]
    [InlineData(SqlServerEncryption.TrustServerCertificate, "encrypt=true&TrustServerCertificate=true")]
    [InlineData(SqlServerEncryption.Off, "encrypt=false&TrustServerCertificate=false")]
    public void Build_Encryption_SetsTheConnectionFlags(SqlServerEncryption encryption, string flags)
    {
        var server = _prod with { Encryption = encryption };

        var datasource = Scalar(
            Parse(CollectorConfig.Build(_connection, [new SqlServerTarget(server, "x")])),
            "receivers",
            $"sqlserver/{CollectorConfig.ComponentSuffix(server.Id)}",
            "datasource");

        Assert.Contains($"?{flags}&", datasource, StringComparison.Ordinal);
    }

    [Fact]
    public void Build_NoServers_IsAnIdleConfigurationTheCollectorAccepts()
    {
        var root = Parse(CollectorConfig.Build(_connection, []));

        Assert.Equal(["nop"], Sequence(root, "service", "pipelines", "logs/idle", "receivers"));
        Assert.Equal(["nop"], Sequence(root, "service", "pipelines", "logs/idle", "exporters"));
        Assert.False(((YamlMappingNode)Node(root, "receivers")).Children.ContainsKey(new YamlScalarNode("sqlserver")));
    }

    [Fact]
    public void Build_AnyAgent_ShipsOnlyItsOwnWarningsAndErrors()
    {
        // The agent's own Info chatter, such as "Memory usage after GC.", is nothing for people to act on (VEY-94).
        var idle = Parse(CollectorConfig.Build(_connection, []));
        var reading = Parse(CollectorConfig.Build(_connection, [new SqlServerTarget(_prod, "s3cret")]));

        Assert.Equal("warn", Scalar(idle, "service", "telemetry", "logs", "level"));
        Assert.Equal("warn", Scalar(reading, "service", "telemetry", "logs", "level"));
    }

    [Fact]
    public void Build_AnyAgent_SendsOnlyItsOwnCpuAndMemoryToVeyra()
    {
        // What the agent costs on its machine, for its card (VEY-135): two figures, once a minute, with its own key.
        // The shape was checked against the 0.140 Collector, which sent only these two.
        var root = Parse(CollectorConfig.Build(_connection, []));
        var metrics = (YamlMappingNode)Node(root, "service", "telemetry", "metrics");
        var otlp = (YamlMappingNode)Node(
            (YamlMappingNode)((YamlSequenceNode)metrics["readers"]).Children.Single(),
            "periodic",
            "exporter",
            "otlp");
        var views = ((YamlSequenceNode)metrics["views"]).Children.Cast<YamlMappingNode>().ToList();

        Assert.Equal("detailed", Scalar(metrics, "level"));
        Assert.Equal("http://veyra:8080/v1/metrics", Scalar(otlp, "endpoint"));
        Assert.Equal("http/protobuf", Scalar(otlp, "protocol"));
        var header = (YamlMappingNode)((YamlSequenceNode)otlp["headers"]).Children.Single();
        Assert.Equal(("Authorization", "Bearer vyk_agentkey"), (Text(header, "name"), Text(header, "value")));
        Assert.Equal(
            ["otelcol_process_cpu_seconds", "otelcol_process_memory_rss", "*"],
            views.Select(view => Scalar(view, "selector", "instrument_name")));
        Assert.True(((YamlMappingNode)Node(views[^1], "stream", "aggregation")).Children.ContainsKey(new YamlScalarNode("drop")));
    }

    [Fact]
    public void Build_VeyraUnderAPath_SendsItsOwnCpuAndMemoryUnderThatPath()
    {
        // Behind a proxy under a path, the figures, with the key, must reach this Veyra, not the host's root.
        var root = Parse(CollectorConfig.Build(new AgentConnection(new Uri("https://example.org/veyra/"), "vyk_k"), []));
        var reader = (YamlMappingNode)((YamlSequenceNode)Node(root, "service", "telemetry", "metrics", "readers"))
            .Children.Single();

        Assert.Equal(
            "https://example.org/veyra/v1/metrics",
            Scalar(reader, "periodic", "exporter", "otlp", "endpoint"));
    }

    [Fact]
    public void Build_AnyAgent_MarksItsOwnTelemetryAsAVeyraAgents()
    {
        // Only a Veyra agent's own CPU and memory go to its card; another Collector's stay stored (ADR 0077).
        var text = CollectorConfig.Build(_connection, []);

        Assert.Equal("true", Scalar(Parse(text), "service", "telemetry", "resource", AgentTelemetry.AgentMarker));
        // Quoted: the Collector refuses a boolean as a resource value, as tried with 0.140.
        Assert.Contains($"{AgentTelemetry.AgentMarker}: \"true\"", text, StringComparison.Ordinal);
    }

    [Fact]
    public void Build_SameInput_GivesTheSameText()
    {
        SqlServerTarget[] targets = [new(_prod, "a"), new(_test, "b")];

        Assert.Equal(CollectorConfig.Build(_connection, targets), CollectorConfig.Build(_connection, targets));
    }

    [Fact]
    public void ComponentSuffix_IsTheIdWithoutDashes()
    {
        Assert.Equal("0195a000000070008000000000000001", CollectorConfig.ComponentSuffix(_prod.Id));
    }

    private static SqlServer Server(
        Guid id,
        string name,
        string address,
        SqlServerEncryption encryption,
        SqlServerPlatform platform = SqlServerPlatform.SqlServer,
        string? database = null) =>
        new(
            Id: id,
            Name: name,
            Address: address,
            Port: 1433,
            Environment: "production",
            AgentId: Guid.Empty,
            Login: "veyra_monitor",
            Encryption: encryption,
            CreatedAt: DateTimeOffset.UnixEpoch,
            ChangedAt: DateTimeOffset.UnixEpoch,
            Platform: platform,
            Database: database);

    [Fact]
    public void Build_SqlServer_ReadsFromMasterAndSaysItIsASqlServer()
    {
        var text = CollectorConfig.Build(_connection, [new SqlServerTarget(_prod, "a")]);

        Assert.Contains("&database=master", text, StringComparison.Ordinal);
        Assert.Contains("'sqlserver' AS platform", text, StringComparison.Ordinal);
        Assert.DoesNotContain("veyra-agent: resource stats", text, StringComparison.Ordinal);
    }

    [Fact]
    public void Build_SqlServer_ReadsTheBackupHistoryEveryFiveMinutesAsRecords()
    {
        var text = CollectorConfig.Build(_connection, [new SqlServerTarget(_prod, "a")]);
        var root = Parse(text);
        var suffix = CollectorConfig.ComponentSuffix(_prod.Id);

        Assert.Equal("5m", Scalar(root, "receivers", $"sqlquery/backups/{suffix}", "collection_interval"));
        Assert.Contains("veyra-agent: backups", text, StringComparison.Ordinal);
        Assert.Contains("'sqlserver.backup' AS veyra_record", text, StringComparison.Ordinal);
        Assert.Contains("msdb.dbo.backupmediafamily", text, StringComparison.Ordinal);
        Assert.Contains(
            $"sqlquery/backups/{suffix}",
            Sequence(root, "service", "pipelines", $"logs/live/{suffix}", "receivers"));
        AssertEveryPipelineReceiverExists(root);
    }

    [Fact]
    public void Build_WatchedServer_ReadsOnlyTheLiveViewEveryFiveSeconds()
    {
        var suffix = CollectorConfig.ComponentSuffix(_prod.Id);
        var usual = Parse(CollectorConfig.Build(_connection, [new SqlServerTarget(_prod, "a")]));

        var watched = Parse(CollectorConfig.Build(_connection, [new SqlServerTarget(_prod, "a", Watched: true)]));

        Assert.Equal("30s", Scalar(usual, "receivers", $"sqlquery/live/{suffix}", "collection_interval"));
        Assert.Equal("5s", Scalar(watched, "receivers", $"sqlquery/live/{suffix}", "collection_interval"));

        foreach (var (key, receiver) in (YamlMappingNode)Node(usual, "receivers"))
        {
            var name = ((YamlScalarNode)key).Value ?? "";

            if (name != $"sqlquery/live/{suffix}"
                && ((YamlMappingNode)receiver).Children.ContainsKey(new YamlScalarNode("collection_interval")))
            {
                Assert.Equal(
                    Scalar(usual, "receivers", name, "collection_interval"),
                    Scalar(watched, "receivers", name, "collection_interval"));
            }
        }
    }

    [Fact]
    public void Build_StateFolder_KeepsTheStatementTextBookmarkOnly()
    {
        var suffix = CollectorConfig.ComponentSuffix(_prod.Id);

        var root = Parse(CollectorConfig.Build(
            _connection,
            [new SqlServerTarget(_prod, "a")],
            stateFolder: "/var/lib/veyra-agent/collector"));

        Assert.Equal(
            "/var/lib/veyra-agent/collector",
            Scalar(root, "extensions", CollectorConfig.StateStorage, "directory"));
        Assert.Equal("true", Scalar(root, "extensions", CollectorConfig.StateStorage, "create_directory"));
        Assert.Equal([CollectorConfig.StateStorage], Sequence(root, "service", "extensions"));
        Assert.Equal(CollectorConfig.StateStorage, Scalar(root, "receivers", $"sqlquery/{suffix}", "storage"));
        Assert.False(((YamlMappingNode)Node(root, "receivers", $"sqlquery/events/{suffix}")).Children.ContainsKey(
            new YamlScalarNode("storage")));
        Assert.False(((YamlMappingNode)Node(root, "receivers", $"sqlquery/live/{suffix}")).Children.ContainsKey(
            new YamlScalarNode("storage")));
    }

    [Fact]
    public void Build_NoStateFolder_KeepsNoState()
    {
        var root = Parse(CollectorConfig.Build(_connection, [new SqlServerTarget(_prod, "a")]));

        Assert.False(root.Children.ContainsKey(new YamlScalarNode("extensions")));
        Assert.False(((YamlMappingNode)Node(root, "service")).Children.ContainsKey(new YamlScalarNode("extensions")));
    }

    [Fact]
    public void Build_WatchedServerWithActivityOff_DoesNotReadTheLiveView()
    {
        var off = _prod with
        {
            Modules = SqlServerModules.Defaults()
                .Select(choice => choice.Id == "activity" ? choice with { Enabled = false } : choice)
                .ToList(),
        };
        var suffix = CollectorConfig.ComponentSuffix(off.Id);

        var root = Parse(CollectorConfig.Build(_connection, [new SqlServerTarget(off, "a", Watched: true)]));

        Assert.False(((YamlMappingNode)Node(root, "receivers")).Children.ContainsKey(
            new YamlScalarNode($"sqlquery/live/{suffix}")));
    }

    [Fact]
    public void Build_SqlServer_ReadsTheMachinesMemoryAndOperatingSystem()
    {
        var text = CollectorConfig.Build(_connection, [new SqlServerTarget(_prod, "a")]);

        Assert.Contains("physical_memory_kb", text, StringComparison.Ordinal);
        Assert.Contains("metric_name: sqlserver.os.memory.total", text, StringComparison.Ordinal);
        Assert.Contains("sys.dm_os_host_info", text, StringComparison.Ordinal);
        Assert.Contains("host_distribution FROM sys.dm_os_host_info), '') AS os_name", text, StringComparison.Ordinal);
        Assert.Contains("host_release FROM sys.dm_os_host_info), '') AS os_release", text, StringComparison.Ordinal);
    }

    [Fact]
    public void Build_ManagedInstance_LeavesOutWhatAzureRunsForIt()
    {
        var instance = Server(
            new Guid("0195a000-0000-7000-8000-000000000003"),
            "sqlmi-01",
            "sqlmi-01.abc.database.windows.net",
            SqlServerEncryption.Required,
            SqlServerPlatform.ManagedInstance);

        var text = CollectorConfig.Build(_connection, [new SqlServerTarget(instance, "a")]);
        var root = Parse(text);
        var suffix = CollectorConfig.ComponentSuffix(instance.Id);

        foreach (var name in new[] { "backup age", "backups", "volumes", "recovery", "log shipping", "cluster nodes" })
        {
            Assert.DoesNotContain($"veyra-agent: {name} ", text, StringComparison.Ordinal);
        }

        Assert.False(((YamlMappingNode)Node(root, "receivers")).Children.ContainsKey($"sqlquery/backups/{suffix}"));

        Assert.Contains("veyra-agent: sessions", text, StringComparison.Ordinal);
        Assert.Contains("veyra-agent: jobs", text, StringComparison.Ordinal);
        Assert.Contains("'managed-instance' AS platform", text, StringComparison.Ordinal);
        Assert.True(((YamlMappingNode)Node(root, "receivers")).Children.ContainsKey($"sqlserver/{suffix}"));
        AssertEveryPipelineReceiverExists(root);
    }

    [Fact]
    public void Build_AzureSqlDatabase_ReadsTheOneDatabaseAndNothingServerWide()
    {
        var database = Server(
            new Guid("0195a000-0000-7000-8000-000000000004"),
            "shop-db",
            "shop.database.windows.net",
            SqlServerEncryption.Required,
            SqlServerPlatform.AzureSqlDatabase,
            "shop");

        var text = CollectorConfig.Build(_connection, [new SqlServerTarget(database, "a")]);
        var root = Parse(text);
        var suffix = CollectorConfig.ComponentSuffix(database.Id);
        var receivers = ((YamlMappingNode)Node(root, "receivers")).Children.Keys
            .Select(key => ((YamlScalarNode)key).Value)
            .ToList();

        Assert.Equal(
            [
                $"sqlquery/{suffix}",
                $"sqlquery/live/{suffix}",
                $"sqlquery/plans/{suffix}",
                $"sqlquery/storage/{suffix}",
                $"sqlquery/azure/{suffix}",
                $"sqlquery/azurestorage/{suffix}",
                $"sqlquery/azureevents/{suffix}",
            ],
            receivers);
        Assert.DoesNotContain("msdb.", text, StringComparison.Ordinal);
        Assert.DoesNotContain("system_health", text, StringComparison.Ordinal);
        Assert.DoesNotContain("&database=master", text, StringComparison.Ordinal);
        Assert.Contains("&database=shop", text, StringComparison.Ordinal);
        Assert.Contains("'azure-sql-database' AS platform", text, StringComparison.Ordinal);
        Assert.Contains(
            $"sqlquery/azureevents/{suffix}",
            ((YamlSequenceNode)Node(root, "service", "pipelines", $"logs/live/{suffix}", "receivers")).Children
                .Select(node => ((YamlScalarNode)node).Value));
        AssertEveryPipelineReceiverExists(root);
    }

    [Fact]
    public void Build_WindowsHostWithEventLogAndIis_AddsEveryHostRead()
    {
        var text = CollectorConfig.Build(
            _connection,
            [new SqlServerTarget(_prod, "a")],
            new HostReads(Windows: true, EventLog: true, Iis: true, Environment: "staging"));
        var root = Parse(text);
        var receivers = Keys(root, "receivers");

        Assert.DoesNotContain("${env:", text, StringComparison.Ordinal);
        Assert.Superset(
            new HashSet<string>
            {
                "hostmetrics",
                "windowseventlog/system",
                "windowseventlog/application",
                "iis",
                "filelog/iis",
                $"sqlserver/{CollectorConfig.ComponentSuffix(_prod.Id)}",
            },
            receivers.ToHashSet());
        Assert.Superset(
            new HashSet<string>
            {
                "metrics/host", "metrics/programs/host", "logs/eventlog/host", "metrics/iis/host", "logs/iis/host",
            },
            Keys(root, "service", "pipelines").ToHashSet());
        Assert.Contains("staging", text, StringComparison.Ordinal);
        AssertEveryPipelineReceiverExists(root);
        AssertEveryPipelineProcessorExists(root);
    }

    [Fact]
    public void Build_WindowsHostWithIis_ReadsTheLogsEveryTwoSeconds()
    {
        // By default the reader looked every 200 ms; with every log IIS ever wrote that cost a VM 8 % of its CPU (VEY-142).
        Assert.Equal("2s", Scalar(IisHost(), "receivers", "filelog/iis", "poll_interval"));
    }

    [Fact]
    public void Build_WindowsHostWithIis_WatchesOnlyTheTwoNewestFilesOfEachSite()
    {
        // Old daily logs are listed but never opened. Two, so lines IIS writes into yesterday's file after midnight,
        // from its buffer, are still read.
        var ordering = (YamlMappingNode)Node(IisHost(), "receivers", "filelog/iis", "ordering_criteria");
        var sort = (YamlMappingNode)((YamlSequenceNode)ordering["sort_by"]).Children.Single();

        Assert.Equal("2", Text(ordering, "top_n"));
        Assert.Equal("numeric", Text(sort, "sort_type"));
        Assert.Equal("n", Text(sort, "regex_key"));
        Assert.Equal("false", Text(sort, "ascending"));
        Assert.Contains("(?P<n>", Text(ordering, "regex"), StringComparison.Ordinal);
        Assert.Contains("(?P<site>", Text(ordering, "group_by"), StringComparison.Ordinal);
    }

    [Theory]
    [InlineData(@"W3SVC1\u_ex261201.log")]
    [InlineData(@"W3SVC2\u_ex.log")]
    [InlineData(@"W3SVC12345\u_extend10.log")]
    [InlineData(@"W3SVC1\u_ex261130_x.log")]
    [InlineData(@"W3SVC3\u_in2612.log")]
    [InlineData(@"W3SVC1\access.log")]
    [InlineData(@"W3SVC7old\notes.log")]
    public void Build_WindowsHostWithIis_OrdersEveryFileTheReaderFinds(string file)
    {
        // With ordering, one path the regex does not match makes the reader return no file at all, which switches off
        // every site's requests; so every path the include pattern finds must match (VEY-142).
        var root = IisHost();
        var include = Sequence(root, "receivers", "filelog/iis", "include").Single();
        var ordering = (YamlMappingNode)Node(root, "receivers", "filelog/iis", "ordering_criteria");
        var path = @"C:\inetpub\logs\LogFiles\" + file;

        Assert.Matches(Glob(include), path);
        Assert.Matches(GoRegex(Text(ordering, "regex")), path);
        Assert.Matches(GoRegex(Text(ordering, "group_by")), path);
    }

    [Theory]
    [InlineData(@"W3SVC\u_ex.log")]
    [InlineData(@"W3SVCold\u_ex.log")]
    [InlineData(@"FTPSVC1\u_ex261201.log")]
    public void Build_WindowsHostWithIis_LeavesOutFoldersWithoutASiteNumber(string file)
    {
        // A W3SVC folder without its site's number would have no number for the ordering, and would switch the reader
        // off for every site, so the include pattern does not find it.
        var include = Sequence(IisHost(), "receivers", "filelog/iis", "include").Single();

        Assert.DoesNotMatch(Glob(include), @"C:\inetpub\logs\LogFiles\" + file);
    }

    [Theory]
    [InlineData("windowseventlog/system", "System")]
    [InlineData("windowseventlog/application", "Application")]
    public void Build_WindowsHostWithEventLog_AsksWindowsForErrorsOnly(string receiver, string channel)
    {
        // Windows hands over only errors and critical events, so the agent never reads and renders the thousands of
        // milder ones a busy host writes (VEY-130). One query per log: a query listing both delivered only System.
        var root = Parse(CollectorConfig.Build(
            _connection,
            [],
            new HostReads(Windows: true, EventLog: true, Iis: false, Environment: "production")));
        var settings = Keys(root, "receivers", receiver);
        var query = ((YamlScalarNode)Node(root, "receivers", receiver, "query")).Value!;

        Assert.DoesNotContain("channel", settings);
        Assert.Contains($"<Select Path=\"{channel}\">*[System[(Level=1 or Level=2)]]</Select>", query, StringComparison.Ordinal);
        Assert.Single(Regex.Matches(query, "<Select "));
    }

    [Fact]
    public void Build_WindowsHost_LeavesOutVolumesWithoutAMountPoint()
    {
        // Their usage cannot be read, and the scraper warned about them at every scrape (VEY-130).
        var root = Parse(CollectorConfig.Build(
            _connection,
            [],
            new HostReads(Windows: true, EventLog: false, Iis: false, Environment: "production")));
        var excluded = (YamlMappingNode)Node(
            root,
            "receivers",
            "hostmetrics",
            "scrapers",
            "filesystem",
            "exclude_mount_points");

        Assert.Equal("^$", ((YamlScalarNode)((YamlSequenceNode)excluded["mount_points"]).Children.Single()).Value);
        Assert.Equal("regexp", Text(excluded, "match_type"));
    }

    [Fact]
    public void Build_WatchedServicesWithoutHostReads_ReadsTheServiceEventsOnlyAndIsNotIdle()
    {
        var text = CollectorConfig.Build(_connection, [], services: new ServiceWatch("staging"));
        var root = Parse(text);

        Assert.DoesNotContain("${env:", text, StringComparison.Ordinal);
        Assert.Equal(["windowseventlog/services"], Keys(root, "receivers"));
        Assert.Equal(["logs/services"], Keys(root, "service", "pipelines"));
        Assert.Contains("value: \"staging\"", text, StringComparison.Ordinal);
        AssertEveryPipelineProcessorExists(root);
    }

    [Fact]
    public void Build_WatchedServices_AsksForTheServiceControlManagersStateChangesFromTheStart()
    {
        var root = Parse(CollectorConfig.Build(
            _connection,
            [],
            new HostReads(Windows: true, EventLog: true, Iis: false, Environment: "production"),
            services: new ServiceWatch("production")));
        var query = ((YamlScalarNode)Node(root, "receivers", "windowseventlog/services", "query")).Value!;

        Assert.Contains("Provider[@Name='Service Control Manager']", query, StringComparison.Ordinal);
        Assert.Contains("EventID=7036 or EventID=7031 or EventID=7034", query, StringComparison.Ordinal);
        Assert.Equal(
            "beginning",
            Text((YamlMappingNode)Node(root, "receivers", "windowseventlog/services"), "start_at"));
        Assert.Contains("windowseventlog/system", Keys(root, "receivers"));
        AssertEveryPipelineProcessorExists(root);
    }

    [Fact]
    public void Build_NoWatchedServices_LeavesTheServiceEventsOut()
    {
        var root = Parse(CollectorConfig.Build(
            _connection,
            [],
            new HostReads(Windows: true, EventLog: true, Iis: false, Environment: "production")));

        Assert.DoesNotContain("windowseventlog/services", Keys(root, "receivers"));
    }

    [Fact]
    public void Build_WindowsHostWithoutEventLogOrIis_ReadsTheHostOnly()
    {
        var root = Parse(CollectorConfig.Build(
            _connection,
            [],
            new HostReads(Windows: true, EventLog: false, Iis: false, Environment: "production")));

        Assert.Equal(["hostmetrics", "hostmetrics/programs"], Keys(root, "receivers"));
        Assert.Equal(["metrics/host", "metrics/programs/host"], Keys(root, "service", "pipelines"));
        AssertEveryPipelineProcessorExists(root);

        // "cpu:" with no value means the scraper's defaults; an empty string instead is refused by the Collector.
        Assert.IsType<YamlMappingNode>(Node(root, "receivers", "hostmetrics", "scrapers", "cpu"));
    }

    [Fact]
    public void Build_LinuxHostWithoutServers_IsNotIdle()
    {
        var root = Parse(CollectorConfig.Build(
            _connection,
            [],
            new HostReads(Windows: false, EventLog: false, Iis: false, Environment: "production")));

        Assert.Equal(["hostmetrics", "hostmetrics/programs"], Keys(root, "receivers"));
        Assert.Equal("/", Scalar(root, "receivers", "hostmetrics", "root_path"));

        // The programs are read under the same root, so a containerised agent reads the host's processes (ADR 0040).
        Assert.Equal("/", Scalar(root, "receivers", "hostmetrics/programs", "root_path"));
        AssertEveryPipelineProcessorExists(root);
    }

    [Fact]
    public void Build_LinuxHostWithDocker_AddsTheContainersStatsAndLogs()
    {
        var text = CollectorConfig.Build(
            _connection,
            [],
            new HostReads(Windows: false, EventLog: false, Iis: false, Environment: "staging", Docker: true));
        var root = Parse(text);

        Assert.DoesNotContain("${env:", text, StringComparison.Ordinal);
        Assert.Equal(["hostmetrics", "hostmetrics/programs", "docker_stats", "filelog/docker"], Keys(root, "receivers"));
        Assert.Equal(
            ["metrics/host", "metrics/programs/host", "metrics/docker/host", "logs/docker/host"],
            Keys(root, "service", "pipelines"));
        Assert.Equal("1.44", Scalar(root, "receivers", "docker_stats", "api_version"));
        Assert.Equal("true", Scalar(root, "receivers", "docker_stats", "metrics", "container.restarts", "enabled"));
        Assert.Equal(
            ["memory_limiter/host", "resourcedetection/host", "resource/host", "batch/host"],
            Sequence(root, "service", "pipelines", "logs/docker/host", "processors"));
        Assert.Contains("staging", text, StringComparison.Ordinal);
        AssertEveryPipelineReceiverExists(root);
        AssertEveryPipelineProcessorExists(root);
    }

    [Fact]
    public void Build_LinuxHostWithDocker_KeepsTheLogLinesExpressionsIntact()
    {
        var root = Parse(CollectorConfig.Build(
            _connection,
            [],
            new HostReads(Windows: false, EventLog: false, Iis: false, Environment: "production", Docker: true)));
        var operators = ((YamlSequenceNode)Node(root, "receivers", "filelog/docker", "operators")).Children
            .Cast<YamlMappingNode>()
            .ToList();

        Assert.Contains(
            operators,
            one => one.Children.TryGetValue(new YamlScalarNode("value"), out var value)
                && ((YamlScalarNode)value).Value == "EXPR(trimSuffix(body, \"\\n\"))");
        Assert.Contains(
            operators,
            one => one.Children.TryGetValue(new YamlScalarNode("to"), out var to)
                && ((YamlScalarNode)to).Value == "resource[\"container.name\"]");
    }

    [Fact]
    public void Build_LinuxHostWithoutDocker_DoesNotReadDocker()
    {
        var root = Parse(CollectorConfig.Build(
            _connection,
            [],
            new HostReads(Windows: false, EventLog: false, Iis: false, Environment: "production", Docker: false)));

        Assert.Equal(["hostmetrics", "hostmetrics/programs"], Keys(root, "receivers"));
        Assert.Equal(["metrics/host", "metrics/programs/host"], Keys(root, "service", "pipelines"));
    }

    [Fact]
    public void Build_WindowsHostWithDocker_DoesNotReadDocker()
    {
        var root = Parse(CollectorConfig.Build(
            _connection,
            [],
            new HostReads(Windows: true, EventLog: false, Iis: false, Environment: "production", Docker: true)));

        Assert.Equal(["hostmetrics", "hostmetrics/programs"], Keys(root, "receivers"));
        Assert.Equal(["metrics/host", "metrics/programs/host"], Keys(root, "service", "pipelines"));
    }

    // A Windows host with IIS, as the agent's configuration has it.
    private static YamlMappingNode IisHost() =>
        Parse(CollectorConfig.Build(
            _connection,
            [],
            new HostReads(Windows: true, EventLog: false, Iis: true, Environment: "production")));

    // A Collector include pattern as a regular expression for a Windows path: * within one folder, [..] one character.
    private static Regex Glob(string pattern)
    {
        var text = new System.Text.StringBuilder("^");

        for (var index = 0; index < pattern.Length; index++)
        {
            var character = pattern[index];

            if (character == '*')
            {
                text.Append(@"[^\\]*");
            }
            else if (character == '[')
            {
                var end = pattern.IndexOf(']', index);
                text.Append(pattern, index, end - index + 1);
                index = end;
            }
            else
            {
                text.Append(Regex.Escape(character.ToString()));
            }
        }

        return new Regex(text.Append('$').ToString(), RegexOptions.IgnoreCase);
    }

    // A Go regular expression in .NET, whose named groups are written (?<name>) instead of (?P<name>).
    private static Regex GoRegex(string pattern) => new(pattern.Replace("(?P<", "(?<", StringComparison.Ordinal));

    private static List<string> Keys(YamlMappingNode root, params string[] path) =>
        ((YamlMappingNode)Node(root, path)).Children.Keys.Select(key => ((YamlScalarNode)key).Value!).ToList();

    // The Collector refuses a pipeline that names a processor it does not define.
    private static void AssertEveryPipelineProcessorExists(YamlMappingNode root)
    {
        var processors = Keys(root, "processors").ToHashSet(StringComparer.Ordinal);

        foreach (var (_, pipeline) in ((YamlMappingNode)Node(root, "service", "pipelines")).Children)
        {
            if (((YamlMappingNode)pipeline).Children.TryGetValue(new YamlScalarNode("processors"), out var list))
            {
                foreach (var processor in ((YamlSequenceNode)list).Children)
                {
                    Assert.Contains(((YamlScalarNode)processor).Value!, processors);
                }
            }
        }
    }

    // The Collector refuses a pipeline that names a receiver it does not define.
    private static void AssertEveryPipelineReceiverExists(YamlMappingNode root)
    {
        var receivers = ((YamlMappingNode)Node(root, "receivers")).Children.Keys
            .Select(key => ((YamlScalarNode)key).Value)
            .ToHashSet(StringComparer.Ordinal);

        foreach (var (_, pipeline) in ((YamlMappingNode)Node(root, "service", "pipelines")).Children)
        {
            foreach (var receiver in ((YamlSequenceNode)((YamlMappingNode)pipeline)["receivers"]).Children)
            {
                Assert.Contains(((YamlScalarNode)receiver).Value, receivers);
            }
        }
    }

    private static YamlMappingNode Parse(string text)
    {
        var stream = new YamlStream();
        stream.Load(new StringReader(text));

        return (YamlMappingNode)stream.Documents[0].RootNode;
    }

    private static YamlNode Node(YamlMappingNode root, params string[] path) =>
        path.Aggregate((YamlNode)root, (node, key) => ((YamlMappingNode)node)[key]);

    private static string Scalar(YamlMappingNode root, params string[] path) =>
        ((YamlScalarNode)Node(root, path)).Value ?? "";

    private static string Text(YamlMappingNode node, string key) => ((YamlScalarNode)node[key]).Value ?? "";

    private static string[] Sequence(YamlMappingNode root, params string[] path) =>
        ((YamlSequenceNode)Node(root, path)).Children.Select(child => ((YamlScalarNode)child).Value ?? "").ToArray();
}
