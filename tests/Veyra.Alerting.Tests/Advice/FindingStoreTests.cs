using Npgsql;
using Veyra.Alerting.Advice;
using Veyra.Core.Advice;
using Veyra.Core.Alerts;
using Veyra.Testing;

namespace Veyra.Alerting.Tests.Advice;

/// <summary>The stored findings of each block and source, from first to last sighting (VEY-208, ADR 0067).</summary>
[Collection(PostgresGroup.Name)]
public class FindingStoreTests(PostgresFixture postgres)
{
    private const string _server = "microsoft.sql_server sql-01";

    private static readonly DateTimeOffset _noon = new(2026, 12, 7, 12, 0, 0, TimeSpan.Zero);

    [Fact]
    public async Task ReplaceAsync_FoundAgain_KeepsTheFirstSightingAndTakesTheNewWords()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        var store = new FindingStore(database);

        await store.ReplaceAsync(Set(_noon, Finding("storage|log|ShopDb", "Log 80% full")), default);
        await store.ReplaceAsync(Set(_noon.AddMinutes(15), Finding("storage|log|ShopDb", "Log 90% full")), default);

        var row = Assert.Single(await RowsAsync(database));
        Assert.Equal(("Log 90% full", _noon, _noon.AddMinutes(15)), (row.Title, row.FirstSeen, row.LastSeen));
        Assert.Null(row.GoneAt);
        Assert.Null(row.CameBackAt);
    }

    [Fact]
    public async Task ReplaceAsync_ReadWithoutIt_MarksItGone_AndFindingItAgainBringsItBack()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        var store = new FindingStore(database);
        await store.ReplaceAsync(Set(_noon, Finding("cpu"), Finding("workers")), default);

        await store.ReplaceAsync(Set(_noon.AddMinutes(15), Finding("workers")), default);
        var gone = (await RowsAsync(database)).Single(row => row.Key == "cpu");
        await store.ReplaceAsync(Set(_noon.AddMinutes(30), Finding("cpu"), Finding("workers")), default);
        var back = (await RowsAsync(database)).Single(row => row.Key == "cpu");

        Assert.Equal(_noon.AddMinutes(15), gone.GoneAt);
        Assert.Null(back.GoneAt);
        Assert.Equal((_noon, _noon.AddMinutes(30)), (back.FirstSeen, back.CameBackAt));
        Assert.Null((await RowsAsync(database)).Single(row => row.Key == "workers").GoneAt);
    }

    [Fact]
    public async Task ReplaceAsync_AnotherSourceOrServer_LeavesItsFindingsAsTheyAre()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        var store = new FindingStore(database);
        await store.ReplaceAsync(Set(_noon, Finding("cpu")), default);

        await store.ReplaceAsync(Set(_noon.AddMinutes(15)) with { Source = FindingSources.Tuning }, default);
        await store.ReplaceAsync(Set(_noon.AddMinutes(15)) with { Name = "microsoft.sql_server sql-02" }, default);
        await store.ReplaceAsync(Set(_noon.AddMinutes(15)) with { Environment = "staging" }, default);

        Assert.Null(Assert.Single(await RowsAsync(database)).GoneAt);
    }

    [Fact]
    public async Task ReplaceAsync_SameKeyTwice_StoresTheFirst()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        var store = new FindingStore(database);

        await store.ReplaceAsync(Set(_noon, Finding("cpu", "first"), Finding("cpu", "second")), default);

        Assert.Equal("first", Assert.Single(await RowsAsync(database)).Title);
    }

    [Fact]
    public async Task ReplaceAsync_LevelsAndImpact_AreStoredAsTheListReadsThem()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        var store = new FindingStore(database);

        await store.ReplaceAsync(
            Set(
                _noon,
                Finding("a") with { Severity = AlertSeverity.Critical, Impact = 1.5 },
                Finding("b") with { Severity = AlertSeverity.Advice, Impact = null }),
            default);

        var rows = (await RowsAsync(database)).OrderBy(row => row.Key).ToList();
        Assert.Equal(
            new (string, double?)[] { ("warning", 1.0), ("advice", null) },
            rows.Select(row => (row.Severity, row.Impact)));
    }

    [Fact]
    public async Task ReplaceAsync_UnknownSource_Throws()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        var store = new FindingStore(database);

        await Assert.ThrowsAsync<ArgumentException>(() =>
            store.ReplaceAsync(Set(_noon, Finding("cpu")) with { Source = "Alert" }, default));
    }

    [Fact]
    public async Task DeleteGoneBeforeAsync_DeletesOnlyFindingsGoneBeforeTheTime()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        var store = new FindingStore(database);
        await store.ReplaceAsync(Set(_noon, Finding("old"), Finding("recent"), Finding("found")), default);
        await store.ReplaceAsync(Set(_noon.AddDays(1), Finding("recent"), Finding("found")), default);
        await store.ReplaceAsync(Set(_noon.AddDays(5), Finding("found")), default);

        var deleted = await store.DeleteGoneBeforeAsync(_noon.AddDays(3), default);

        Assert.Equal(1, deleted);
        Assert.Equal(["found", "recent"], (await RowsAsync(database)).Select(row => row.Key).Order());
    }

    private static FindingSet Set(DateTimeOffset at, params FoundFinding[] findings) =>
        new(FindingSources.SqlServer, "production", AlertBlockKind.Database, _server, at, findings);

    private static FoundFinding Finding(string key, string title = "A finding") =>
        new(
            key,
            "ShopDb",
            title,
            "Why it matters.",
            "What to do.",
            "SELECT 1;",
            AlertSeverity.Warning,
            null,
            "/databases/microsoft.sql_server/sql-01/storage");

    private static async Task<List<StoredFinding>> RowsAsync(NpgsqlDataSource database)
    {
        await using var command = database.CreateCommand(
            """
            SELECT key, title, severity, impact, first_seen, last_seen, gone_at, came_back_at
            FROM alerting.finding
            ORDER BY key
            """);
        await using var reader = await command.ExecuteReaderAsync();
        var rows = new List<StoredFinding>();

        while (await reader.ReadAsync())
        {
            rows.Add(new StoredFinding(
                reader.GetString(0),
                reader.GetString(1),
                reader.GetString(2),
                reader.IsDBNull(3) ? null : reader.GetDouble(3),
                reader.GetFieldValue<DateTimeOffset>(4),
                reader.GetFieldValue<DateTimeOffset>(5),
                reader.IsDBNull(6) ? null : reader.GetFieldValue<DateTimeOffset>(6),
                reader.IsDBNull(7) ? null : reader.GetFieldValue<DateTimeOffset>(7)));
        }

        return rows;
    }

    private sealed record StoredFinding(
        string Key,
        string Title,
        string Severity,
        double? Impact,
        DateTimeOffset FirstSeen,
        DateTimeOffset LastSeen,
        DateTimeOffset? GoneAt,
        DateTimeOffset? CameBackAt);
}
