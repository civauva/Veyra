using Microsoft.Extensions.Time.Testing;
using Veyra.Storage.Flow;
using Veyra.Testing;

namespace Veyra.Storage.Tests.Flow;

/// <summary>The database's and the traces' sizes for the Data flow screen (VEY-125, ADR 0045).</summary>
[Collection(PostgresGroup.Name)]
public class StorageSizeStoreTests(PostgresFixture postgres)
{
    [Fact]
    public async Task GetAsync_MigratedDatabase_ReadsItsNameAndSizesAndKeepsThemForAMinute()
    {
        await using var database = await postgres.CreateMigratedDatabaseAsync(new StorageMigrations());
        var clock = new FakeTimeProvider(new DateTimeOffset(2026, 11, 30, 10, 0, 0, TimeSpan.Zero));
        var options = new TestOptionsMonitor<StorageOptions>(new StorageOptions { TraceRetentionDays = 9 });
        using var store = new StorageSizeStore(database, options, clock);

        var first = await store.GetAsync(CancellationToken.None);
        await TestStores.Spans(database).WriteAsync(
            [Traces.SpanStoreTests.Span(
                Traces.SpanStoreTests.Id(1) + Traces.SpanStoreTests.Id(1),
                Traces.SpanStoreTests.Id(2),
                null,
                "GET /orders",
                clock.GetUtcNow(),
                10)],
            CancellationToken.None);
        var kept = await store.GetAsync(CancellationToken.None);
        clock.Advance(TimeSpan.FromMinutes(2));
        var later = await store.GetAsync(CancellationToken.None);

        Assert.False(string.IsNullOrEmpty(first.Database));
        Assert.True(first.DatabaseBytes > 0);
        Assert.Equal((first.TraceBytes, 9), (kept.TraceBytes, kept.TraceRetentionDays));
        Assert.True(later.TraceBytes >= first.TraceBytes);
    }
}
