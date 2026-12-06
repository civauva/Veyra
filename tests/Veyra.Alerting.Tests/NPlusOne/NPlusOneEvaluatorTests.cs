using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Time.Testing;
using Npgsql;
using Veyra.Alerting.Alerts;
using Veyra.Alerting.NPlusOne;
using Veyra.Core.Alerts;
using Veyra.Core.Telemetry;
using Veyra.Core.Traces;
using Veyra.Testing;

namespace Veyra.Alerting.Tests.NPlusOne;

/// <summary>The rule that raises a caution for an N+1 on a route (VEY-99, ADR 0035).</summary>
[Collection(PostgresGroup.Name)]
public class NPlusOneEvaluatorTests(PostgresFixture postgres)
{
    private static readonly DateTimeOffset _noon = new(2026, 11, 30, 12, 0, 0, TimeSpan.Zero);

    private readonly FakeTimeProvider _clock = new(_noon);

    private readonly FakeTraces _traces = new();

    private readonly FakeRates _rates = new();

    [Fact]
    public async Task EvaluateAsync_RouteRepeatsAStatement_OpensACautionOnTheService()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        _rates.Add("production", "shop-api");
        _traces.Calls["shop-api"] = [Call("/orders", "SELECT customers", most: 24), Call("/cart", "SELECT cart", 3)];

        await Evaluator(database).EvaluateAsync(default);

        var alert = Assert.Single(await OpenAsync(database));
        Assert.Equal(
            ("production", new AlertSubject(AlertBlockKind.Service, "shop-api", "GET /orders · SELECT customers")),
            (alert.Environment, alert.Subject));
        Assert.Equal((AlertSeverity.Caution, 24, 10), (alert.Severity, alert.Value, alert.Threshold));
        var asked = Assert.Single(_traces.Asked);
        Assert.Equal(
            (_noon - NPlusOneRule.Window, _noon, NPlusOneRule.MaxRequests),
            (asked.Query.From, asked.Query.To, asked.MaxRequests));
        Assert.Equal(["shop-api"], asked.Query.Services);
        Assert.Equal(["production"], asked.Query.Environments);
    }

    [Fact]
    public async Task EvaluateAsync_HttpCallsAndRoutesBelowTheLevel_OpenNothing()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        _rates.Add("production", "shop-api");
        _traces.Calls["shop-api"] =
        [
            Call("/orders", "SELECT customers", most: 9),
            Call("/orders", "payments.example.com", most: 40) with { Kind = RouteCallKind.Http },
        ];

        await Evaluator(database).EvaluateAsync(default);

        Assert.Empty(await OpenAsync(database));
    }

    [Fact]
    public async Task EvaluateAsync_RunsEveryFiveMinutes_AndClosesWhenTheRepeatsStop()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        _rates.Add("production", "shop-api");
        _traces.Calls["shop-api"] = [Call("/orders", "SELECT customers", most: 24)];
        var evaluator = Evaluator(database);
        await evaluator.EvaluateAsync(default);

        _traces.Calls["shop-api"] = [];
        _clock.Advance(TimeSpan.FromMinutes(1));
        await evaluator.EvaluateAsync(default);
        var stillOpen = await OpenAsync(database);
        _clock.Advance(NPlusOneRule.Interval);
        await evaluator.EvaluateAsync(default);

        Assert.Single(stillOpen);
        Assert.Equal(2, _traces.Asked.Count);
        Assert.Empty(await OpenAsync(database));
    }

    [Fact]
    public async Task EvaluateAsync_ReadsTheBusiestServicesOnly()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);

        for (var index = 0; index < NPlusOneRule.MaxServices + 5; index++)
        {
            _rates.Add("production", $"service-{index:D2}", total: 1_000 - index);
        }

        await Evaluator(database).EvaluateAsync(default);

        Assert.Equal(NPlusOneRule.MaxServices, _traces.Asked.Count);
        Assert.DoesNotContain(_traces.Asked, asked => asked.Query.Services![0] == "service-24");
    }

    [Fact]
    public async Task EvaluateAsync_RuleAndFindingsOff_ReadsNothing()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        _rates.Add("production", "shop-api");

        await Evaluator(database, enabled: false, findings: false).EvaluateAsync(default);

        Assert.Empty(_traces.Asked);
    }

    [Fact]
    public async Task EvaluateAsync_RuleOff_KeepsTheFindingsAndOpensNothing()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        _rates.Add("production", "shop-api");
        _traces.Calls["shop-api"] =
        [
            Call("/orders", "SELECT customers", most: 24),
            Call("/cart", "SELECT cart", 3),
            Call("/orders", "payments.example.com", most: 40) with { Kind = RouteCallKind.Http },
        ];

        await Evaluator(database, enabled: false).EvaluateAsync(default);

        Assert.Empty(await OpenAsync(database));
        var finding = Assert.Single(await FindingsAsync(database));
        Assert.Equal(
            ("production", "/orders", "SELECT customers", 24),
            (finding.Environment, finding.Route, finding.Statement, finding.MostCalls));
    }

    [Fact]
    public async Task EvaluateAsync_ServiceReadWithoutTheRepeats_MarksTheFindingGone()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        _rates.Add("production", "shop-api");
        _traces.Calls["shop-api"] = [Call("/orders", "SELECT customers", most: 24)];
        var evaluator = Evaluator(database);
        await evaluator.EvaluateAsync(default);

        _traces.Calls["shop-api"] = [];
        _clock.Advance(NPlusOneRule.Interval);
        await evaluator.EvaluateAsync(default);

        Assert.Equal(_noon + NPlusOneRule.Interval, Assert.Single(await FindingsAsync(database)).GoneAt);
    }

    [Fact]
    public async Task EvaluateAsync_FindingsOff_StillRaisesTheAlert_AndKeepsNoFinding()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        _rates.Add("production", "shop-api");
        _traces.Calls["shop-api"] = [Call("/orders", "SELECT customers", most: 24)];

        await Evaluator(database, findings: false).EvaluateAsync(default);

        Assert.Single(await OpenAsync(database));
        Assert.Empty(await FindingsAsync(database));
    }

    // The rule is off by default and the findings on; every test but those about that switches the rule on.
    private NPlusOneEvaluator Evaluator(NpgsqlDataSource database, bool enabled = true, bool findings = true)
    {
        var options = new AlertingOptions();
        options.NPlusOne.Enabled = enabled;
        options.NPlusOne.Findings = findings;

        return new NPlusOneEvaluator(
            _rates,
            _traces,
            new AlertStore(database),
            new AlertTransitions(new AlertStore(database), NullLogger<AlertTransitions>.Instance),
            new NPlusOneFindingStore(database),
            new TestOptionsMonitor<AlertingOptions>(options),
            _clock);
    }

    private static Task<IReadOnlyList<NPlusOneFinding>> FindingsAsync(NpgsqlDataSource database) =>
        new NPlusOneFindingStore(database).ListAsync(
            new NPlusOneFindingQuery("shop-api", null, _noon.AddDays(-1), _noon.AddDays(1), 50),
            CancellationToken.None);

    private static Task<IReadOnlyList<AlertState>> OpenAsync(NpgsqlDataSource database) =>
        new AlertStore(database).ListOpenAsync(AlertRules.NPlusOne, CancellationToken.None);

    private static RouteCall Call(string route, string target, int most) => new(
        route,
        "GET",
        RouteCallKind.Database,
        target,
        RouteRequests: 40,
        Requests: 12,
        Calls: most * 12,
        MostPerRequest: most,
        Total: TimeSpan.FromSeconds(3),
        P95: TimeSpan.FromMilliseconds(4));

    private sealed class FakeRates : ILogRates
    {
        private readonly List<ServiceLogRate> _rates = [];

        public void Add(string environment, string service, long total = 100) =>
            _rates.Add(new ServiceLogRate(environment, service, total, 0));

        public Task<IReadOnlyList<ServiceLogRate>> GetServiceRatesAsync(
            DateTimeOffset windowStart,
            DateTimeOffset windowEnd,
            CancellationToken cancellationToken) => Task.FromResult<IReadOnlyList<ServiceLogRate>>(_rates);
    }

    private sealed class FakeTraces : ITraceSearch
    {
        public Dictionary<string, IReadOnlyList<RouteCall>> Calls { get; } = [];

        public List<(TraceQuery Query, int MaxRequests)> Asked { get; } = [];

        public Task<RouteCalls> RouteCallsAsync(TraceQuery query, int maxRequests, CancellationToken cancellationToken)
        {
            Asked.Add((query, maxRequests));

            var calls = Calls.GetValueOrDefault(query.Services![0]) ?? [];

            return Task.FromResult(new RouteCalls(40, calls));
        }

        public Task<TracePage> ListAsync(TraceQuery query, CancellationToken cancellationToken) =>
            throw new NotSupportedException();

        public Task<TraceDurations> DurationsAsync(
            TraceQuery query,
            int maxPoints,
            CancellationToken cancellationToken) => throw new NotSupportedException();

        public Task<IReadOnlyList<TraceServiceCount>> ServicesAsync(
            TraceQuery query,
            CancellationToken cancellationToken) => throw new NotSupportedException();

        public Task<TraceFigures> FiguresAsync(TraceQuery query, CancellationToken cancellationToken) =>
            throw new NotSupportedException();

        public Task<TraceCount> CountAsync(TraceQuery query, CancellationToken cancellationToken) =>
            throw new NotSupportedException();

        public Task<IReadOnlyList<Span>> GetTraceAsync(
            string traceId,
            DateTimeOffset? around,
            CancellationToken cancellationToken) => throw new NotSupportedException();
    }
}
