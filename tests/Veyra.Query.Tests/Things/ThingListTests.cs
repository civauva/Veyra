using Veyra.Core.Alerts;
using Veyra.Core.Security;
using Veyra.Core.Things;
using Veyra.Query.Resources;
using Veyra.Query.Things;

namespace Veyra.Query.Tests.Things;

/// <summary>
/// Inventory's list of every thing (ADR 0058): worst first across the kinds, each row with what needs you, each kind
/// counted under the other filters, a page at a time.
/// </summary>
public class ThingListTests
{
    private static readonly DateTimeOffset _now = new(2026, 12, 3, 12, 0, 0, TimeSpan.Zero);

    private static readonly IReadOnlySet<string> _everyKind = new HashSet<string>(ThingKinds.All);

    [Fact]
    public void Page_MixedKinds_CriticalsThenWarningsThenSilentThenTheRestByName()
    {
        ThingCandidate[] things =
        [
            Service("zeta"),
            Service("alpha"),
            Host("web-01"),
            Database("microsoft.sql_server SQL-01", "SQL-01", silent: true),
            Check("Shop"),
            Host("web-02"),
        ];
        AlertState[] alerts =
        [
            Alert("error-rate", "production", AlertSubject.Service("zeta"), AlertSeverity.Critical),
            Alert("disk-space", null, AlertSubject.Host("web-02", "/"), AlertSeverity.Warning),
        ];

        var page = Page(things, alerts, Filter());

        Assert.Equal(
            ["zeta", "web-02", "SQL-01", "alpha", "Shop", "web-01"],
            page.Items.Select(item => item.Label));
        Assert.Equal(
            ["Critical", "Warning", "Ok", "Ok", "Ok", "Ok"],
            page.Items.Select(item => item.Health));
        Assert.True(page.Items[2].Silent);
        Assert.Equal(6, page.Total);
        Assert.Null(page.Next);
    }

    [Fact]
    public void Page_ThingWithAlerts_SaysItsWorstAlertItsAreaAndHowMany()
    {
        AlertState[] alerts =
        [
            Alert("latency-p95", "production", AlertSubject.Service("checkout"), AlertSeverity.Warning),
            Alert("error-rate", "production", AlertSubject.Service("checkout"), AlertSeverity.Critical),
            Alert("error-rate", "staging", AlertSubject.Service("checkout"), AlertSeverity.Critical),
        ];

        var item = Assert.Single(Page([Service("checkout")], alerts, Filter()).Items);

        Assert.Equal("service:production:checkout", item.Id);
        Assert.Equal((1, 1), (item.Criticals, item.Warnings));
        Assert.Equal("error-rate", item.Rule);
        Assert.Equal(ThingAreas.AreaOf(ThingKinds.Service, null, "error-rate"), item.Area);
    }

    [Fact]
    public void Page_KindAndHealthChosen_ListsThoseAndCountsEveryReadableKindUnderTheHealth()
    {
        ThingCandidate[] things = [Service("checkout"), Service("billing"), Host("web-01"), Host("web-02"), Check("Shop")];
        AlertState[] alerts =
        [
            Alert("error-rate", "production", AlertSubject.Service("checkout"), AlertSeverity.Critical),
            Alert("disk-space", null, AlertSubject.Host("web-01", "/"), AlertSeverity.Critical),
        ];
        var readable = new HashSet<string> { ThingKinds.Service, ThingKinds.Host };

        var page = ThingList.Page(
            things,
            alerts,
            ReadScope.Everything,
            Filter([ThingKinds.Host], "critical"),
            readable,
            null,
            50)!;

        Assert.Equal(["web-01"], page.Items.Select(item => item.Label));
        Assert.Equal(new ThingCountsResponseShape(1, null, 1, null, null, null), Shape(page));
    }

    [Fact]
    public void Page_LongList_TakesTheNextPageFromTheCursorAndRefusesAStrangeOne()
    {
        ThingCandidate[] things = [Host("a"), Host("b"), Host("c")];

        var first = ThingList.Page(things, [], ReadScope.Everything, Filter(), _everyKind, null, 2)!;
        var second = ThingList.Page(things, [], ReadScope.Everything, Filter(), _everyKind, first.Next, 2)!;

        Assert.Equal(["a", "b"], first.Items.Select(item => item.Label));
        Assert.Equal(["c"], second.Items.Select(item => item.Label));
        Assert.Null(second.Next);
        Assert.Null(ThingList.Page(things, [], ReadScope.Everything, Filter(), _everyKind, "not-a-cursor", 2));
    }

    [Fact]
    public void Page_AlertTheyDoNotSee_DoesNotLightTheThing()
    {
        var scope = ReadScope.Of(new HashSet<string> { "production" }, null, null);
        AlertState[] alerts = [Alert("disk-space", "staging", AlertSubject.Host("web-01", "/"), AlertSeverity.Critical)];

        var item = Assert.Single(ThingList.Page([Host("web-01")], alerts, scope, Filter(), _everyKind, null, 50)!.Items);

        Assert.Equal("Ok", item.Health);
    }

    private static Veyra.Query.Things.Api.ThingListResponse Page(
        IReadOnlyList<ThingCandidate> things,
        IReadOnlyList<AlertState> alerts,
        ThingListFilter filter) =>
        ThingList.Page(things, alerts, ReadScope.Everything, filter, _everyKind, null, 50)!;

    private static ThingListFilter Filter(string[]? kinds = null, string? health = null) =>
        new(new HashSet<string>(kinds ?? []), ResourceHealthFilter.Parse(health is null ? null : [health])!);

    private static ThingCountsResponseShape Shape(Veyra.Query.Things.Api.ThingListResponse page) =>
        new(
            page.Counts.Services,
            page.Counts.Databases,
            page.Counts.Hosts,
            page.Counts.Containers,
            page.Counts.Jobs,
            page.Counts.Checks);

    private static ThingCandidate Service(string name) =>
        new(ThingTarget.Block(new ThingId(ThingKinds.Service, "production", name)), name, null, false, _now);

    private static ThingCandidate Host(string name) =>
        new(ThingTarget.Block(new ThingId(ThingKinds.Host, "", name)), name, null, false, _now);

    private static ThingCandidate Database(string name, string label, bool silent) =>
        new(ThingTarget.Block(new ThingId(ThingKinds.Database, "", name)), label, "SQL Server", silent, _now);

    private static ThingCandidate Check(string name) =>
        new(
            new ThingTarget(
                new ThingId(ThingKinds.Check, "production", Guid.CreateVersion7().ToString()),
                AlertBlockKind.Check,
                name,
                "production",
                null,
                ByEnvironment: true),
            name,
            "https://shop.example.com",
            false,
            null);

    private static AlertState Alert(string rule, string? environment, AlertSubject subject, AlertSeverity severity) =>
        new(
            Guid.CreateVersion7(),
            rule,
            environment,
            subject,
            severity,
            1,
            1,
            0.5,
            TimeSpan.FromMinutes(5),
            _now.AddMinutes(-10),
            _now.AddMinutes(-1),
            null);

    // The counts as a value, so one assertion compares them all.
    private sealed record ThingCountsResponseShape(
        int? Services,
        int? Databases,
        int? Hosts,
        int? Containers,
        int? Jobs,
        int? Checks);
}
