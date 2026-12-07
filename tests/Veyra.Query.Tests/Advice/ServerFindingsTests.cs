using Veyra.Core.Advice;
using Veyra.Core.Alerts;
using Veyra.Query.Advice;
using Veyra.Query.Queries.Api;
using Veyra.Query.Server.Api;
using Veyra.Query.Storage.Api;

namespace Veyra.Query.Tests.Advice;

/// <summary>A SQL Server's findings and tuning advice as the Advice list stores them (VEY-208, ADR 0067).</summary>
public class ServerFindingsTests
{
    private const string _engine = "microsoft.sql_server";

    private const string _server = "sql 01";

    [Theory]
    [InlineData("critical", AlertSeverity.Warning)]
    [InlineData("warning", AlertSeverity.Warning)]
    [InlineData("Warning", AlertSeverity.Warning)]
    [InlineData("caution", AlertSeverity.Advice)]
    [InlineData("info", AlertSeverity.Advice)]
    [InlineData(null, AlertSeverity.Advice)]
    public void LevelOf_PagesSeverity_IsWarningOrAdvice(string? severity, AlertSeverity expected)
    {
        Assert.Equal(expected, ServerFindings.LevelOf(severity));
    }

    [Fact]
    public void Of_EveryArea_NamesEachFindingAndWhereItShows()
    {
        var configuration = new ConfigurationResponse(
            [],
            [Warning("xp-cmdshell", "warning", "xp_cmdshell is on")],
            [],
            []);
        var storage = new StorageResponse([], [], [])
        {
            NeedsDoing =
            [
                new StorageFindingResponse(Warning("log-backup", "caution", "No log backup for 26 hours"), "ShopDb"),
            ],
        };
        var indexes = new IndexesResponse(
            [Warning("missing-index", "caution", "An index on Orders would save 80%")],
            []);

        var found = ServerFindings.Of(_engine, _server, null, configuration, storage, indexes);

        Assert.Equal(
            [
                ("configuration|xp-cmdshell||xp_cmdshell is on", (string?)null, AlertSeverity.Warning,
                    "/databases/microsoft.sql_server/sql%2001/server"),
                ("storage|log-backup|ShopDb|No log backup for # hours", "ShopDb", AlertSeverity.Advice,
                    "/databases/microsoft.sql_server/sql%2001/storage"),
                ("indexes|missing-index||An index on Orders would save #%", null, AlertSeverity.Advice,
                    "/databases/microsoft.sql_server/sql%2001/storage"),
            ],
            found.Select(finding => (finding.Key, finding.Part, finding.Severity, finding.Link)));
        Assert.All(found, finding => Assert.Null(finding.Impact));
    }

    [Fact]
    public void Of_FiguresMove_TheFindingStaysTheSame()
    {
        var before = Of(Configuration("SQL Server uses 85% of the CPU"));
        var after = Of(Configuration("SQL Server uses 91.5% of the CPU"));

        Assert.Equal(Assert.Single(before).Key, Assert.Single(after).Key);
    }

    [Fact]
    public void Of_NothingRead_FindsNothing()
    {
        Assert.Empty(ServerFindings.Of(_engine, _server, null, null, null, null));
    }

    [Fact]
    public void Tuning_Items_CarryTheirShareAndOpenTheStatementOrTheList()
    {
        var index = new AdviceResponse(
            "index",
            "warning",
            "Add an index on dbo.Orders (CustomerId)",
            "Why.",
            "Fix.",
            "CREATE INDEX …",
            0)
        {
            Index = new AdviceIndexResponse("ShopDb", "dbo.Orders", ["CustomerId"], [], null),
        };
        var scan = new AdviceResponse(
            "large-scan",
            "caution",
            "Reads all 1,200 rows of dbo.Cart",
            "Why.",
            "Fix.",
            null,
            0);
        var tuning = new TuningResponse(
            "24h",
            [
                new TuningItemResponse(
                    index,
                    [new TuningStatementResponse("0xA", "orders", 30), new TuningStatementResponse("0xB", "cart", 10)],
                    40,
                    0.38),
                new TuningItemResponse(scan, [new TuningStatementResponse("0xC", "cart", 5)], 5, 0.05),
            ],
            30,
            105);

        var found = ServerFindings.Tuning(_engine, _server, tuning);

        Assert.Equal(
            [
                ("index|ShopDb|dbo.Orders|CustomerId", "ShopDb", AlertSeverity.Warning, (double?)0.38,
                    "/databases/microsoft.sql_server/sql%2001/queries"),
                ("large-scan|0xC|Reads all # rows of dbo.Cart", null, AlertSeverity.Advice, 0.05,
                    "/databases/microsoft.sql_server/sql%2001/queries/0xC"),
            ],
            found.Select(finding => (finding.Key, finding.Part, finding.Severity, finding.Impact, finding.Link)));
        Assert.Equal("CREATE INDEX …", found[0].Script);
    }

    [Fact]
    public void Of_KeyTooLongToIndex_IsCutWithAHashOfTheWhole()
    {
        var first = Of(Configuration(new string('a', 500) + "x"));
        var second = Of(Configuration(new string('a', 500) + "y"));

        Assert.Equal(FoundFinding.MaxKey, Assert.Single(first).Key.Length);
        Assert.NotEqual(Assert.Single(first).Key, Assert.Single(second).Key);
    }

    private static IReadOnlyList<FoundFinding> Of(ConfigurationResponse configuration) =>
        ServerFindings.Of(_engine, _server, null, configuration, null, null);

    private static ConfigurationResponse Configuration(string title) =>
        new([], [Warning("cpu", "warning", title)], [], []);

    private static PlanWarningResponse Warning(string kind, string severity, string title) =>
        new(kind, severity, title, "Why it matters.", "What to do.", null);
}
