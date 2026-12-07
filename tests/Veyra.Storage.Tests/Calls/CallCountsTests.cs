using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Time.Testing;
using Veyra.Core.Topology;
using Veyra.Core.Traces;
using Veyra.Storage.Calls;
using Veyra.Storage.Ingest;
using Veyra.Storage.Maintenance;
using Veyra.Storage.Metrics;
using Veyra.Testing;
using static Veyra.Storage.Tests.Traces.SpanStoreTests;

namespace Veyra.Storage.Tests.Calls;

/// <summary>The calls counted per minute when spans are stored, for the topology (VEY-125, ADR 0043).</summary>
[Collection(PostgresGroup.Name)]
public class CallCountsTests(PostgresFixture postgres)
{
    private static readonly DateTimeOffset _at = new(2026, 11, 30, 10, 0, 0, TimeSpan.Zero);

    [Fact]
    public void Target_DatabaseSpan_IsItsSystemAndServer()
    {
        var span = Client(("db.system.name", "postgresql"), ("server.address", "pg-01"), ("db.namespace", "shop"));

        Assert.Equal((CallTargetKind.Database, "postgresql pg-01"), CallCounts.Target(span));
    }

    [Fact]
    public void Target_PeerService_WinsOverItsAddress()
    {
        var span = Client(("peer.service", "payments-api"), ("server.address", "10.0.0.7"));

        Assert.Equal((CallTargetKind.Service, "payments-api"), CallCounts.Target(span));
    }

    [Fact]
    public void Target_HttpCall_IsItsHost_FromTheAddressOrTheUrl()
    {
        Assert.Equal(
            (CallTargetKind.Http, "api.stripe.com"),
            CallCounts.Target(Client(("server.address", "API.Stripe.com"), ("server.port", "443"))));
        Assert.Equal(
            (CallTargetKind.Http, "payments-api"),
            CallCounts.Target(Client(("url.full", "http://payments-api:8080/charge?x=1"))));
    }

    [Fact]
    public void Target_MessagingAndOthers_AreReadOrLeftOut()
    {
        Assert.Equal(
            (CallTargetKind.Messaging, "order-events"),
            CallCounts.Target(
                Client(("messaging.system", "rabbitmq"), ("messaging.destination.name", "order-events"))));
        Assert.Null(CallCounts.Target(Client(("rpc.method", "Ping"))));
        Assert.Null(CallCounts.Target(Client(("server.address", "x")) with { Kind = SpanKind.Internal }));
    }

    [Fact]
    public void Percentile95_OfBuckets_IsTheUpperBoundItFallsIn()
    {
        long[] buckets = new long[CallCounts.Bounds.Length + 1];
        buckets[2] = 90;
        buckets[6] = 10;

        Assert.Equal(100, CallCounts.Percentile95(buckets));
        Assert.Null(CallCounts.Percentile95(new long[CallCounts.Bounds.Length + 1]));
    }

    [Fact]
    public async Task WriteAsync_Spans_AreCountedPerCallerAndTarget()
    {
        await using var database = await postgres.CreateMigratedDatabaseAsync(new StorageMigrations());
        var spans = TestStores.Spans(database);

        await spans.WriteAsync(
        [
            Span(Trace(1), Id(1), null, "GET /orders", _at, 120),
            Span(Trace(1), Id(2), Id(1), "SELECT orders", _at.AddMilliseconds(3), 4) with
            {
                Attributes = Attributes(("db.system.name", "postgresql"), ("server.address", "pg-01")),
            },
            Span(Trace(1), Id(3), Id(1), "SELECT orders", _at.AddMilliseconds(9), 30, SpanStatus.Error) with
            {
                Attributes = Attributes(("db.system.name", "postgresql"), ("server.address", "pg-01")),
            },
            Span(Trace(1), Id(4), Id(1), "POST", _at.AddMilliseconds(50), 600) with
            {
                Attributes = Attributes(("server.address", "api.stripe.com")),
            },
        ], default);
        var calls = await new CallCountStore(database).ListAsync(_at.AddHours(-1), _at.AddHours(1), null, default);

        var inbound = Assert.Single(calls, call => call.Kind == CallTargetKind.Inbound);
        var db = Assert.Single(calls, call => call.Kind == CallTargetKind.Database);
        var stripe = Assert.Single(calls, call => call.Kind == CallTargetKind.Http);
        Assert.Equal(("payments", "", 1L, 0L), (inbound.Service, inbound.Target, inbound.Calls, inbound.Errors));
        Assert.Equal(("postgresql pg-01", 2L, 1L), (db.Target, db.Calls, db.Errors));
        Assert.Equal(50, db.P95Milliseconds);
        Assert.Equal(("api.stripe.com", 1000d), (stripe.Target, stripe.P95Milliseconds!.Value));
        Assert.All(calls, call => Assert.Equal("production", call.Environment));
    }

    [Fact]
    public async Task ListAsync_OtherEnvironmentOrWindow_IsLeftOut()
    {
        await using var database = await postgres.CreateMigratedDatabaseAsync(new StorageMigrations());
        await TestStores.Spans(database).WriteAsync([Span(Trace(1), Id(1), null, "GET /", _at, 10)], default);
        var store = new CallCountStore(database);

        Assert.Empty(await store.ListAsync(_at.AddHours(-1), _at.AddHours(1), ["staging"], default));
        Assert.Empty(await store.ListAsync(_at.AddHours(1), _at.AddHours(2), null, default));
        Assert.Single(await store.ListAsync(_at.AddHours(-1), _at.AddHours(1), ["production"], default));
    }

    [Fact]
    public async Task ListHostsAsync_Spans_KeepWhereEachServiceRanLast()
    {
        await using var database = await postgres.CreateMigratedDatabaseAsync(new StorageMigrations());
        var spans = TestStores.Spans(database);

        await spans.WriteAsync(
        [
            Span(Trace(1), Id(1), null, "GET /", _at, 10) with { HostName = "app-01" },
            Span(Trace(2), Id(2), null, "GET /", _at.AddSeconds(70), 10) with { HostName = "app-02" },
            Span(Trace(3), Id(3), null, "GET /", _at.AddSeconds(20), 10),
        ], default);
        await spans.WriteAsync(
            [Span(Trace(4), Id(4), null, "GET /", _at.AddMinutes(5), 10) with { HostName = "app-01" }],
            default);
        await spans.WriteAsync(
            [Span(Trace(5), Id(5), null, "GET /", _at.AddMinutes(-30), 10) with { HostName = "app-01" }],
            default);
        var store = new CallCountStore(database);

        var hosts = await store.ListHostsAsync(_at.AddHours(-1), null, default);

        Assert.Equal(
            [
                new ServiceHost("production", "payments", "app-01", _at.AddMinutes(5)),
                new ServiceHost("production", "payments", "app-02", _at.AddMinutes(1)),
            ],
            hosts.OrderBy(host => host.Host, StringComparer.Ordinal));
        Assert.Equal(
            ["app-01"],
            (await store.ListHostsAsync(_at.AddMinutes(2), null, default)).Select(host => host.Host));
        Assert.Empty(await store.ListHostsAsync(_at.AddHours(-1), ["staging"], default));
    }

    [Fact]
    public async Task ApplyAsync_ServiceHostsNotSeenForSevenDays_AreForgotten()
    {
        await using var database = await postgres.CreateMigratedDatabaseAsync(new StorageMigrations());
        await TestStores.Spans(database).WriteAsync(
        [
            Span(Trace(1), Id(1), null, "GET /", _at.AddDays(-8), 10) with { HostName = "old-01" },
            Span(Trace(2), Id(2), null, "GET /", _at.AddDays(-1), 10) with { HostName = "app-01" },
        ], default);
        var retention = new IngestCountRetention(
            database,
            new FakeTimeProvider(_at),
            NullLogger<IngestCountRetention>.Instance);

        await retention.ApplyAsync(default);

        Assert.Equal(
            ["app-01"],
            (await new CallCountStore(database).ListHostsAsync(_at.AddDays(-30), null, default))
                .Select(host => host.Host));
    }

    [Fact]
    public async Task ClearAsync_Telemetry_ForgetsTheCallsAndWhereServicesRan()
    {
        await using var database = await postgres.CreateMigratedDatabaseAsync(new StorageMigrations());
        await TestStores.Spans(database).WriteAsync(
            [Span(Trace(1), Id(1), null, "GET /", _at, 10) with { HostName = "app-01" }],
            default);
        var store = new CallCountStore(database);

        await new StorageClearer(
            database,
            new MetricStore(database, TestStores.Options, TimeProvider.System, NullLogger<MetricStore>.Instance)).ClearAsync(default);

        Assert.Empty(await store.ListAsync(_at.AddHours(-1), _at.AddHours(1), null, default));
        Assert.Empty(await store.ListHostsAsync(_at.AddHours(-1), null, default));
    }

    private static Span Client(params (string Key, string Value)[] attributes) =>
        Span(Trace(1), Id(2), Id(1), "call", _at, 5) with { Attributes = Attributes(attributes) };

    private static Dictionary<string, string> Attributes(params (string Key, string Value)[] pairs) =>
        pairs.ToDictionary(pair => pair.Key, pair => pair.Value);
}
