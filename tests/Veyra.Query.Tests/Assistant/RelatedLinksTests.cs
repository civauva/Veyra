using Veyra.Core.Assistant;
using Veyra.Core.Security;
using Veyra.Core.Things;
using Veyra.Query.Assistant;
using Veyra.Query.Topology;

namespace Veyra.Query.Tests.Assistant;

/// <summary>The Assistant's Related links from the map, and how the modules' answers merge (ADR 0070).</summary>
public class RelatedLinksTests
{
    private static readonly DateTimeOffset _now = new(2026, 12, 8, 12, 0, 0, TimeSpan.Zero);

    private static readonly ThingId _server = new("database", "", "microsoft.sql_server sql-01");

    [Fact]
    public void Of_DatabaseOnTheMap_LinksItsCallersBusiestFirstWithWhy()
    {
        var map = Model(
            [
                Node("service:production:checkout-api", "service"),
                Node("service:production:billing", "service"),
                Node("database:production:microsoft.sql_server sql-01", "database"),
            ],
            [
                Edge("service:production:billing", "database:production:microsoft.sql_server sql-01", 0.5, 0),
                Edge("service:production:checkout-api", "database:production:microsoft.sql_server sql-01", 12, 0.03),
            ]);

        var links = CallerLinks.Of(map, _server, CallerAccess.Everything);

        Assert.Equal(["checkout-api", "billing"], links.Select(link => link.Label));
        Assert.Equal("/services/checkout-api", links[0].Href);
        Assert.Equal("Calls it, 12 a second, 3% failing", links[0].Why);
        Assert.Equal("Calls it, 30 a minute", links[1].Why);
    }

    [Fact]
    public void Of_PersonWithoutTheAreaOfTheCaller_LeavesItOut()
    {
        var map = Model(
            [
                Node("service:production:checkout-api", "service"),
                Node("database:production:microsoft.sql_server sql-01", "database"),
            ],
            [Edge("service:production:checkout-api", "database:production:microsoft.sql_server sql-01", 12, 0)]);
        var databasesOnly = CallerAccess.Nobody with
        {
            Levels = new Dictionary<AccessArea, AreaLevel> { [AccessArea.Databases] = AreaLevel.View },
        };

        Assert.Empty(CallerLinks.Of(map, _server, databasesOnly));
    }

    [Fact]
    public void Href_DatabaseServer_IsItsPage()
    {
        var href = CallerLinks.Href(Node("database:production:microsoft.sql_server sql-01", "database"));

        Assert.Equal("/databases/microsoft.sql_server/sql-01", href);
    }

    [Fact]
    public void Merge_ManyLinks_KeepsEightMostRelevantOncePerPage()
    {
        var many = Enumerable.Range(0, 10)
            .Select(index => new RelatedLink($"Link {index}", $"/services/s{index}", "Calls it", index))
            .ToList();
        var again = new RelatedThings([new RelatedLink("Again", "/services/s9", "Twice", 0)], []);

        var merged = AssistantController.Merge([new RelatedThings(many, []), again]);

        Assert.Equal(AssistantController.MaxLinks, merged.Related.Count);
        Assert.Equal("Link 9", merged.Related[0].Label);
        Assert.Single(merged.Related, link => link.Href == "/services/s9");
    }

    private static TopologyResponse Model(TopologyNodeResponse[] nodes, TopologyEdgeResponse[] edges) => new(
        _now.AddHours(-1),
        _now,
        nodes,
        edges,
        [],
        null,
        new TopologySummaryResponse(0, 0, 0, null));

    private static TopologyNodeResponse Node(string id, string kind) => new(
        id,
        kind,
        id.Split(':', 3)[2],
        "production",
        null,
        kind,
        0,
        id,
        "ok",
        0,
        null,
        null,
        null,
        null);

    private static TopologyEdgeResponse Edge(string from, string to, double calls, double errors) => new(
        $"{from}->{to}",
        from,
        to,
        "calls",
        calls,
        errors,
        20,
        "ok",
        "traces");
}
