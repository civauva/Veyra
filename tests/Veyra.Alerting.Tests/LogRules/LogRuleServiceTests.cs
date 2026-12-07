using Microsoft.Extensions.Time.Testing;
using Npgsql;
using Veyra.Alerting.LogRules;
using Veyra.Core.Alerts;
using Veyra.Core.Audit;
using Veyra.Core.LogRules;
using Veyra.Testing;

namespace Veyra.Alerting.Tests.LogRules;

/// <summary>
/// Changes to the alert rules on log queries (ADR 0060 section 5): bounded, audited, and handed to the log writer at
/// once.
/// </summary>
[Collection(PostgresGroup.Name)]
public class LogRuleServiceTests(PostgresFixture postgres)
{
    private readonly FakeTimeProvider _clock = new(new DateTimeOffset(2026, 12, 7, 12, 0, 0, TimeSpan.Zero));

    private readonly RecordingAudit _audit = new();

    private readonly RecordingMatchers _matchers = new();

    [Fact]
    public async Task CreateAsync_Saved_AuditsItAndHandsItToTheLogWriterAtOnce()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);

        var state = await Service(database).CreateAsync(Draft("Billing charges failing"), "Ana", default);

        var record = Assert.Single(_audit.Records);
        Assert.Equal((VeyraAudit.LogRuleCreated, "Ana"), (record.Action, record.Actor));
        Assert.Equal(state.Rule.Id, Assert.Single(_matchers.Current.Rules).Rule);
    }

    [Fact]
    public async Task CreateAsync_AtTheLimit_IsRefused()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        var service = Service(database);

        for (var index = 0; index < 3; index++)
        {
            await new LogRuleStore(database).CreateAsync(Draft($"Rule {index}"), _clock.GetUtcNow(), "Ana", default);
        }

        var refused = await Assert.ThrowsAsync<AlertingValidationException>(
            () => service.CreateAsync(Draft("One more"), "Ana", default));

        Assert.Contains("at most 3", refused.Message, StringComparison.Ordinal);
    }

    [Fact]
    public async Task DeleteAsync_Deleted_AuditsItAndStopsCountingIt()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        var service = Service(database);
        var state = await service.CreateAsync(Draft("Billing charges failing"), "Ana", default);

        Assert.True(await service.DeleteAsync(state.Rule.Id, "Ben", default));
        Assert.False(await service.DeleteAsync(state.Rule.Id, "Ben", default));

        Assert.Equal(VeyraAudit.LogRuleDeleted, _audit.Records[^1].Action);
        Assert.Empty(_matchers.Current.Rules);
    }

    private LogRuleService Service(NpgsqlDataSource database) =>
        new(
            new LogRuleStore(database),
            new LogRuleBook(new LogRuleStore(database), _matchers),
            _audit,
            _clock,
            new TestOptionsMonitor<AlertingOptions>(new AlertingOptions { MaxLogRules = 3 }));

    private static LogRuleDraft Draft(string name) =>
        new(
            Name: name,
            Query: "service:billing AND level>=error",
            Environment: null,
            Subject: AlertSubject.Service("billing"),
            Window: TimeSpan.FromMinutes(5),
            Comparison: LogRuleComparison.Above,
            Threshold: 5,
            Severity: AlertSeverity.Warning,
            Meaning: "Customers cannot pay.",
            Fix: "Check the card provider.",
            Enabled: true,
            Channels: []);

    private sealed class RecordingAudit : IAuditWriter
    {
        public List<AuditRecord> Records { get; } = [];

        public Task WriteAsync(IReadOnlyList<AuditRecord> records, CancellationToken cancellationToken)
        {
            Records.AddRange(records);

            return Task.CompletedTask;
        }
    }

    private sealed class RecordingMatchers : ILogRuleMatchers
    {
        public LogRuleSet Current { get; private set; } = LogRuleSet.Empty;

        public void Use(LogRuleSet rules) => Current = rules;
    }
}
