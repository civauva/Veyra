using Npgsql;
using Veyra.Testing;

namespace Veyra.Alerting.Tests.Advice;

/// <summary>The findings table and the indexes the Advice list reads through (VEY-208, ADR 0067).</summary>
[Collection(PostgresGroup.Name)]
public class FindingsMigrationTests(PostgresFixture postgres)
{
    [Fact]
    public async Task Migrate_FindingsTable_HasThePartialIndexesOfEverySourceOfTheList()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);

        await using var command = database.CreateCommand(
            "SELECT indexname FROM pg_indexes WHERE schemaname = 'alerting' ORDER BY indexname");
        await using var reader = await command.ExecuteReaderAsync();
        var indexes = new List<string>();

        while (await reader.ReadAsync())
        {
            indexes.Add(reader.GetString(0));
        }

        Assert.Contains("finding_pkey", indexes);
        Assert.Contains("finding_open", indexes);
        Assert.Contains("finding_gone_at", indexes);
        Assert.Contains("alert_open_advice", indexes);
        Assert.Contains("n_plus_one_finding_open", indexes);
    }

    [Theory]
    [InlineData("'Alert'", "'advice'", "0.5")]
    [InlineData("'SqlServer'", "'critical'", "0.5")]
    [InlineData("'SqlServer'", "'advice'", "1.5")]
    public async Task Migrate_FindingOutsideItsChecks_IsRefused(string source, string severity, string impact)
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);

        await using var command = database.CreateCommand(
            $"""
            INSERT INTO alerting.finding
                (source, environment, block_kind, block_name, key, title, why, fix, severity, impact, link,
                 first_seen, last_seen)
            VALUES ({source}, '', 'database', 'microsoft.sql_server sql-01', 'cpu', 't', 'w', 'f', {severity},
                    {impact}, '/databases', now(), now())
            """);

        var refused = await Assert.ThrowsAsync<PostgresException>(() => command.ExecuteNonQueryAsync());
        Assert.Equal(PostgresErrorCodes.CheckViolation, refused.SqlState);
    }
}
