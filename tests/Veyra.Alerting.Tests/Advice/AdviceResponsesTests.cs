using Veyra.Alerting.Advice;
using Veyra.Core.Alerts;
using Veyra.Core.Security;

namespace Veyra.Alerting.Tests.Advice;

/// <summary>The Advice list's rows as a person reads them (ADR 0067): worded, masked, and linked.</summary>
public class AdviceResponsesTests
{
    private static readonly DateTimeOffset _noon = new(2026, 12, 7, 12, 0, 0, TimeSpan.Zero);

    [Fact]
    public void Row_NPlusOneFinding_SaysTheRouteAndHidesTheStatementWhenTheTeamsHideSql()
    {
        var row = NPlusOne("SELECT * FROM customers WHERE id = @id");

        var shown = AdviceResponses.Row(row, [], showSqlText: true);
        var hidden = AdviceResponses.Row(row, [], showSqlText: false);

        Assert.Equal("GET /orders/{id} runs one statement 24 times in a request", shown.Title);
        Assert.Contains("SELECT * FROM customers", shown.Why, StringComparison.Ordinal);
        Assert.DoesNotContain("SELECT", hidden.Why, StringComparison.Ordinal);
        Assert.Contains(SensitiveData.Hidden, hidden.Why, StringComparison.Ordinal);
        Assert.Equal("/services/shop-api/routes/GET%20%2Forders%2F%7Bid%7D", shown.Link);
        Assert.Equal(
            ("service:production:shop-api", "service", "production", "shop-api", "GET /orders/{id}"),
            (shown.Thing, shown.Kind, shown.Environment, shown.Name, shown.Part));
    }

    [Fact]
    public void Row_NPlusOneAlert_HidesTheStatementOfItsPart()
    {
        var row = Alert("n-plus-one", AlertBlockKind.Service, "shop-api", "GET /orders · SELECT secret");

        var hidden = AdviceResponses.Row(row, [], showSqlText: false);

        Assert.Equal($"GET /orders · {SensitiveData.Hidden}", hidden.Part);
        Assert.DoesNotContain("secret", hidden.Title, StringComparison.Ordinal);
        Assert.Equal(AdviceWords.NPlusOneFix, hidden.Fix);
    }

    [Fact]
    public void Row_AdviceAlert_OpensTheAlertWithTheWordsOfItsRule()
    {
        var row = Alert("disk-filling", AlertBlockKind.Host, "web-01", "/var");

        var response = AdviceResponses.Row(row, [], showSqlText: true);

        Assert.Equal("/alerts/0b7e3c7e-0000-4000-8000-000000000001", response.Link);
        Assert.Equal(
            ("host::web-01", "host", "", "Advice"),
            (response.Thing, response.Kind, response.Environment, response.Severity));
        Assert.Contains("/var", response.Title, StringComparison.Ordinal);
        Assert.False(string.IsNullOrEmpty(response.Why));
        Assert.False(string.IsNullOrEmpty(response.Fix));
    }

    [Fact]
    public void Row_CatalogRuleAtAdvice_SaysWhatItsGuidanceSays()
    {
        var row = Alert("db-vlf-count", AlertBlockKind.Database, "microsoft.sql_server sql-01", "ShopDb");

        var response = AdviceResponses.Row(row, [], showSqlText: true);

        Assert.False(string.IsNullOrEmpty(response.Why));
        Assert.Equal("database::microsoft.sql_server sql-01", response.Thing);
    }

    [Fact]
    public void Row_StoredFinding_KeepsItsWordsLinkAndImpact()
    {
        var row = new AdviceRow(
            "Tuning",
            "Tuning:abc",
            null,
            "database",
            AlertBlockKind.Database,
            null,
            "microsoft.sql_server sql-01",
            "ShopDb",
            null,
            null,
            "Add an index on dbo.Orders (CustomerId)",
            "It serves 4 statements.",
            "Review the script and add it.",
            "CREATE INDEX …",
            AlertSeverity.Warning,
            0.38,
            _noon,
            _noon.AddDays(1),
            "/databases/microsoft.sql_server/sql-01/queries/0xABC",
            null,
            null,
            null,
            null);

        var response = AdviceResponses.Row(row, [], showSqlText: false);

        Assert.Equal(
            ("Warning", 0.38, "CREATE INDEX …", "/databases/microsoft.sql_server/sql-01/queries/0xABC", "ShopDb"),
            (response.Severity, response.Impact, response.Script, response.Link, response.Part));
        Assert.Equal((_noon, (DateTimeOffset?)_noon.AddDays(1)), (response.Since, response.CameBackAt));
    }

    [Fact]
    public void From_Things_MostRowsFirstThenByName()
    {
        var page = new AdvicePage(
            [],
            [
                new AdviceThingCount("service", "production", AlertBlockKind.Service, "billing", null, null, 2),
                new AdviceThingCount("host", "", AlertBlockKind.Host, "web-01", null, null, 5),
                new AdviceThingCount("service", "production", AlertBlockKind.Service, "auth", null, null, 2),
            ],
            9,
            new AdviceCursor(AdviceSort.Impact, 1, -1, _noon, "Alert:x"));

        var response = AdviceResponses.From(page, [], showSqlText: true);

        Assert.Equal(["web-01", "auth", "billing"], response.Things.Select(thing => thing.Name));
        Assert.Equal([5, 2, 2], response.Things.Select(thing => thing.Count));
        Assert.Equal(9, response.Total);
        Assert.NotNull(response.NextCursor);
    }

    private static AdviceRow NPlusOne(string statement) => new(
        "NPlusOne",
        "NPlusOne:abc",
        null,
        "service",
        AlertBlockKind.Service,
        "production",
        "shop-api",
        "GET /orders/{id}",
        null,
        null,
        null,
        null,
        null,
        null,
        AlertSeverity.Advice,
        null,
        _noon,
        null,
        null,
        24,
        statement,
        "GET",
        "/orders/{id}");

    private static AdviceRow Alert(string rule, AlertBlockKind kind, string block, string? part) => new(
        "Alert",
        "Alert:0b7e3c7e-0000-4000-8000-000000000001",
        rule,
        AlertSubject.KindNameOf(kind),
        kind,
        "production",
        block,
        part,
        null,
        null,
        null,
        null,
        null,
        null,
        AlertSeverity.Advice,
        null,
        _noon,
        null,
        null,
        3,
        null,
        null,
        null);
}
