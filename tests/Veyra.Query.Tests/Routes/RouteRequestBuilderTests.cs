using System.Globalization;
using Veyra.Core.Security;
using Veyra.Core.Traces;
using Veyra.Query.Routes;

namespace Veyra.Query.Tests.Routes;

public class RouteRequestBuilderTests
{
    private static readonly DateTimeOffset _from = new(2026, 11, 10, 11, 0, 0, TimeSpan.Zero);

    private static readonly RouteRequestQuery _query = new(_from, _from.AddHours(1), "orders", "/orders", "POST");

    private readonly FakeRouteRequestSearch _search = new();

    [Fact]
    public async Task PointsAsync_ManyRequests_KeepsEveryFailedAndSlowOneAndSamplesTheRest()
    {
        for (var i = 0; i < 100; i++)
        {
            Add(i, _from.AddSeconds(i * 30), i < 94 ? 100 : 2_000, failed: i == 10);
        }

        var points = await Builder().PointsAsync(_query, default);

        Assert.Equal((100, 2_000d, 1, 6), (points.Read, points.P95Ms!.Value, points.Failed, points.Slow));
        Assert.Equal(100, points.Points.Count);
        Assert.Equal(points.Points.OrderBy(point => point.Start), points.Points);
        Assert.Equal(Id(10), Assert.Single(points.Points, point => point.Failed).SpanId);
    }

    [Fact]
    public async Task RequestsAsync_Slowest_ListsThemWithSpansAndTheirLongestWait()
    {
        Add(1, _from.AddMinutes(1), 400);
        Add(2, _from.AddMinutes(2), 3_900);
        Add(3, _from.AddMinutes(3), 900);
        _search.Spans[Trace(2)] = 46;
        _search.Calls.Add(new RequestCall(Id(2), RouteCallKind.Http, "POST /charges", "payments-api", 3,
            TimeSpan.FromMilliseconds(3_200), false));
        _search.Calls.Add(new RequestCall(Id(2), RouteCallKind.Database, "SELECT invoices", null, 12,
            TimeSpan.FromMilliseconds(220), true));

        var table = await Builder().RequestsAsync(_query, RouteRequestOrder.Slowest, 2, Everyone(), default);

        Assert.Equal([Id(2), Id(3)], table.Requests.Select(request => request.SpanId));
        Assert.Equal((3, "slowest"), (table.Read, table.Order));
        var slowest = table.Requests[0];
        Assert.Equal(46, slowest.Spans);
        Assert.Equal(("service", "POST /charges", "payments-api", 3_200d), (
            slowest.WaitingOn!.Kind,
            slowest.WaitingOn.Target,
            slowest.WaitingOn.Service,
            slowest.WaitingOn.Ms));
        Assert.Null(table.Requests[1].WaitingOn);
    }

    [Fact]
    public async Task RequestsAsync_Newest_ComesNewestFirst()
    {
        Add(1, _from.AddMinutes(1), 400);
        Add(2, _from.AddMinutes(2), 3_900);

        var table = await Builder().RequestsAsync(_query, RouteRequestOrder.Newest, 20, Everyone(), default);

        Assert.Equal([Id(2), Id(1)], table.Requests.Select(request => request.SpanId));
    }

    [Fact]
    public async Task RequestsAsync_SqlTextHidden_MasksAStatementWithoutASummary()
    {
        Add(1, _from.AddMinutes(1), 400);
        _search.Calls.Add(new RequestCall(Id(1), RouteCallKind.Database, "SELECT * FROM secrets", null, 1,
            TimeSpan.FromMilliseconds(300), false));
        var hidden = Everyone() with { ShowSqlText = false };

        var table = await Builder().RequestsAsync(_query, RouteRequestOrder.Slowest, 20, hidden, default);

        Assert.Equal(SensitiveData.Hidden, table.Requests[0].WaitingOn!.Target);
    }

    [Fact]
    public async Task TimeAsync_TwoPeriods_SaysPerTargetAndOwnCodeAgainstUsual()
    {
        // Now: two requests of 1,000 ms, each 700 ms on payments-api and 12 statements of 10 ms. Before: one of 400 ms
        // with 100 ms on payments-api.
        foreach (var i in new[] { 1, 2 })
        {
            Add(i, _from.AddMinutes(i), 1_000);
            _search.Calls.Add(new RequestCall(Id(i), RouteCallKind.Http, "POST /charges", "payments-api", 1,
                TimeSpan.FromMilliseconds(700), false));
            _search.Calls.Add(new RequestCall(Id(i), RouteCallKind.Database, "SELECT invoices", null, 12,
                TimeSpan.FromMilliseconds(120), true));
        }

        Add(9, _from.AddMinutes(-30), 400);
        _search.Calls.Add(new RequestCall(Id(9), RouteCallKind.Http, "POST /charges", "payments-api", 1,
            TimeSpan.FromMilliseconds(100), false));

        var time = await Builder().TimeAsync(_query with { FailedOnly = true }, Everyone(), default);

        Assert.Equal((2, 1, 1_000d, 400d), (time.Requests, time.UsualRequests, time.AverageMs!.Value, time.UsualAverageMs!.Value));
        Assert.Equal(["service", "own", "database"], time.Parts.Select(part => part.Kind));
        var payments = time.Parts[0];
        Assert.Equal((700d, 100d, 1d), (payments.MsPerRequest, payments.UsualMsPerRequest!.Value, payments.CallsPerRequest));
        Assert.Equal((180d, 300d), (time.Parts[1].MsPerRequest, time.Parts[1].UsualMsPerRequest!.Value));
        Assert.True(time.Parts[2].NPlusOne);
        Assert.Equal(0, time.Parts[2].UsualMsPerRequest);

        // The failure filter is not where time goes; the period before is as long as the window.
        Assert.All(_search.Queries, query => Assert.False(query.FailedOnly));
        Assert.Contains(_search.Queries, query => query.From == _from.AddHours(-1) && query.To == _from);
    }

    [Fact]
    public async Task TimeAsync_ManyTargets_FoldsTheSmallestIntoOthers()
    {
        Add(1, _from.AddMinutes(1), 1_000);

        for (var target = 0; target < 9; target++)
        {
            _search.Calls.Add(new RequestCall(Id(1), RouteCallKind.Http, $"host-{target}", null, 1,
                TimeSpan.FromMilliseconds(10 + target), false));
        }

        var time = await Builder().TimeAsync(_query, Everyone(), default);

        Assert.Equal(RouteRequestsView.MaxParts + 1, time.Parts.Count);
        var others = time.Parts[^1];
        Assert.Equal(("others", 4), (others.Kind, others.Targets));
        Assert.Null(others.UsualMsPerRequest);
    }

    [Fact]
    public async Task TimeAsync_EveryPartAsked_ListsTheFoldedTargetsToo()
    {
        // "Everything else" opens its folded targets (ADR 0058): asked for every part, none is folded.
        Add(1, _from.AddMinutes(1), 1_000);

        for (var target = 0; target < 9; target++)
        {
            _search.Calls.Add(new RequestCall(Id(1), RouteCallKind.Http, $"host-{target}", null, 1,
                TimeSpan.FromMilliseconds(10 + target), false));
        }

        var time = await Builder().TimeAsync(_query, Everyone(), RouteRequestsView.MostParts, default);

        Assert.Equal(10, time.Parts.Count);
        Assert.DoesNotContain(time.Parts, part => part.Kind == "others");
    }

    [Fact]
    public async Task TimeAsync_Statements_SayWhetherTheyAreNamedByTheirSummary()
    {
        Add(1, _from.AddMinutes(1), 1_000);
        _search.Calls.Add(new RequestCall(Id(1), RouteCallKind.Database, "SELECT invoices", null, 1,
            TimeSpan.FromMilliseconds(20), true));
        _search.Calls.Add(new RequestCall(Id(1), RouteCallKind.Database, "SELECT * FROM carts WHERE id = $1", null, 1,
            TimeSpan.FromMilliseconds(10), false));

        var time = await Builder().TimeAsync(_query, Everyone(), default);

        Assert.True(time.Parts.Single(part => part.Target == "SELECT invoices").Summarized);
        Assert.False(time.Parts.Single(part => part.Target.StartsWith("SELECT *", StringComparison.Ordinal)).Summarized);
    }

    private static CallerAccess Everyone() => CallerAccess.Everything;

    private static string Trace(int number) => number.ToString("x32", CultureInfo.InvariantCulture);

    private static string Id(int number) => number.ToString("x16", CultureInfo.InvariantCulture);

    private void Add(int number, DateTimeOffset start, int milliseconds, bool failed = false) =>
        _search.Requests.Add((
            new RouteRequest(Trace(number), Id(number), start, TimeSpan.FromMilliseconds(milliseconds), failed, 200,
                "orders-1", "production"),
            "/orders"));

    private RouteRequestBuilder Builder() => new(_search);
}
