using Veyra.Alerting.LogRules;
using Veyra.Alerting.Notifications;
using Veyra.Alerting.Tests.Notifications;
using Veyra.Core.Alerts;
using Veyra.Testing;

namespace Veyra.Alerting.Tests.LogRules;

/// <summary>
/// Alert rules on log queries kept in <c>alerting.log_rule</c> (ADR 0060 section 5): saved, read back whole, and a new
/// version of the query when it changes.
/// </summary>
[Collection(PostgresGroup.Name)]
public class LogRuleStoreTests(PostgresFixture postgres)
{
    private static readonly DateTimeOffset _now = new(2026, 12, 7, 10, 0, 0, TimeSpan.Zero);

    [Fact]
    public async Task CreateAsync_ThenFind_ReturnsEveryFieldAsVersionOne()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        var channel = await new ChannelStore(database).InsertAsync(Channels.Email("on-call", "a@example.com"), default);
        var store = new LogRuleStore(database);

        var created = await store.CreateAsync(Draft() with { Channels = [channel.Id] }, _now, "ana", default);
        var found = await store.FindAsync(created.Id, default);

        Assert.NotNull(found);
        Assert.Equal(created with { Channels = [] }, found with { Channels = [] });
        Assert.Equal([channel.Id], found.Channels);
        Assert.Equal(1, found.Version);
        Assert.Equal(_now, found.VersionSince);
        Assert.Equal(("ana", "ana"), (found.CreatedBy, found.UpdatedBy));
    }

    [Fact]
    public async Task CreateAsync_NameTakenIgnoringCase_Throws()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        var store = new LogRuleStore(database);
        await store.CreateAsync(Draft(), _now, "ana", default);

        await Assert.ThrowsAsync<AlertingConflictException>(
            () => store.CreateAsync(Draft() with { Name = "BILLING CHARGES FAILING" }, _now, "ana", default));
    }

    [Fact]
    public async Task CreateAsync_ChannelThatDoesNotExist_Throws()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);

        await Assert.ThrowsAsync<AlertingValidationException>(
            () => new LogRuleStore(database).CreateAsync(
                Draft() with { Channels = [Guid.NewGuid()] },
                _now,
                "ana",
                default));
    }

    [Fact]
    public async Task UpdateAsync_ChangedQuery_StartsANewVersion()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        var store = new LogRuleStore(database);
        var created = await store.CreateAsync(Draft(), _now, "ana", default);

        var renamed = await store.UpdateAsync(
            created.Id,
            Draft() with { Name = "Charges" },
            _now.AddHours(1),
            "bo",
            default);
        var requeried = await store.UpdateAsync(
            created.Id,
            Draft() with { Name = "Charges", Query = "service:billing timeout" },
            _now.AddHours(2),
            "bo",
            default);

        Assert.Equal((1, _now), (renamed!.Version, renamed.VersionSince));
        Assert.Equal((2, _now.AddHours(2)), (requeried!.Version, requeried.VersionSince));
        Assert.Equal(("ana", "bo"), (requeried.CreatedBy, requeried.UpdatedBy));
    }

    [Fact]
    public async Task UpdateAsync_ChangedEnvironmentAndChannels_StartsANewVersionAndReplacesTheChannels()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        var channels = new ChannelStore(database);
        var first = await channels.InsertAsync(Channels.Email("on-call", "a@example.com"), default);
        var second = await channels.InsertAsync(Channels.Email("team", "b@example.com"), default);
        var store = new LogRuleStore(database);
        var created = await store.CreateAsync(Draft() with { Channels = [first.Id] }, _now, "ana", default);

        var updated = await store.UpdateAsync(
            created.Id,
            Draft() with { Environment = "production", Channels = [second.Id] },
            _now.AddHours(1),
            "bo",
            default);

        Assert.Equal(2, updated!.Version);
        Assert.Equal([second.Id], updated.Channels);
    }

    [Fact]
    public async Task UpdateAndDeleteAsync_RuleThatDoesNotExist_SayNothingChanged()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        var store = new LogRuleStore(database);

        Assert.Null(await store.UpdateAsync(Guid.NewGuid(), Draft(), _now, "ana", default));
        Assert.False(await store.DeleteAsync(Guid.NewGuid(), default));
    }

    [Fact]
    public async Task ListAsync_RulesSaved_ListsThemByNameAndDeletesOne()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        var store = new LogRuleStore(database);
        var billing = await store.CreateAsync(Draft(), _now, "ana", default);
        await store.CreateAsync(Draft() with { Name = "Absent orders" }, _now, "ana", default);

        Assert.True(await store.DeleteAsync(billing.Id, default));
        var rules = await store.ListAsync(default);

        Assert.Equal(["Absent orders"], rules.Select(rule => rule.Name));
        Assert.Equal(1, await store.CountAsync(default));
    }

    private static LogRuleDraft Draft() =>
        new(
            Name: "Billing charges failing",
            Query: "service:billing AND level>=error AND \"Charge for\"",
            Environment: null,
            Subject: AlertSubject.Service("billing"),
            Window: TimeSpan.FromMinutes(5),
            Comparison: LogRuleComparison.Above,
            Threshold: 5,
            Severity: AlertSeverity.Critical,
            Meaning: "Customers cannot pay.",
            Fix: "Check the card provider's status page.",
            Enabled: true,
            Channels: []);
}
