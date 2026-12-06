using System.Globalization;
using Microsoft.Extensions.DependencyInjection;
using Veyra.Alerting.Alerts;
using Veyra.Alerting.Jobs;
using Veyra.Core.Activity;
using Veyra.Core.Alerts;
using Veyra.Core.Traces;
using Veyra.Testing;

namespace Veyra.Api.Tests.Alerting;

/// <summary>
/// The failed-job rule (ADR 0059) against PostgreSQL: the runs the span and activity writers keep, read by the rule's
/// own statement, open alerts on traced jobs only.
/// </summary>
[Collection(PostgresGroup.Name)]
public class JobFailedRuleTests(PostgresFixture postgres)
{
    [Fact]
    public async Task EvaluateAsync_TracedAndAgentJobsFailed_OpensAnAlertOnTheTracedJobOnly()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        var now = DateTimeOffset.UtcNow;
        await factory.Services.GetRequiredService<ISpanWriter>().WriteAsync(
            [Run("1", "production", now.AddMinutes(-20), SpanStatus.Error)],
            CancellationToken.None);
        await factory.Services.GetRequiredService<IDatabaseActivityWriter>().WriteAsync(
            [AgentRun(now.AddMinutes(-10))],
            CancellationToken.None);

        await factory.Services.GetRequiredService<JobFailedEvaluator>().EvaluateAsync(CancellationToken.None);

        var alert = Assert.Single(await OpenAsync(factory));
        Assert.Equal(
            (AlertBlockKind.Service, "billing", "nightly-import", "production"),
            (alert.Subject.Kind, alert.Subject.Name, alert.Subject.Part, alert.Environment));
    }

    [Fact]
    public async Task EvaluateAsync_SameJobFailedInTwoEnvironments_OpensAnAlertInEach()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        var now = DateTimeOffset.UtcNow;
        await factory.Services.GetRequiredService<ISpanWriter>().WriteAsync(
            [
                Run("1", "production", now.AddMinutes(-20), SpanStatus.Error),
                Run("2", "staging", now.AddMinutes(-15), SpanStatus.Error),
            ],
            CancellationToken.None);

        await factory.Services.GetRequiredService<JobFailedEvaluator>().EvaluateAsync(CancellationToken.None);

        Assert.Equal(
            ["production", "staging"],
            (await OpenAsync(factory)).Select(alert => alert.Environment!).Order(StringComparer.Ordinal));
    }

    [Fact]
    public async Task EvaluateAsync_LaterRunSucceeded_ClosesTheAlertThroughTheOpenAlertsJob()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        var now = DateTimeOffset.UtcNow;
        var spans = factory.Services.GetRequiredService<ISpanWriter>();
        var evaluator = factory.Services.GetRequiredService<JobFailedEvaluator>();
        await spans.WriteAsync([Run("1", "production", now.AddMinutes(-20), SpanStatus.Error)], CancellationToken.None);
        await evaluator.EvaluateAsync(CancellationToken.None);
        Assert.Single(await OpenAsync(factory));

        await spans.WriteAsync([Run("2", "production", now.AddMinutes(-5), SpanStatus.Ok)], CancellationToken.None);
        await evaluator.EvaluateAsync(CancellationToken.None);

        Assert.Empty(await OpenAsync(factory));
    }

    private static Task<IReadOnlyList<AlertState>> OpenAsync(VeyraApiFactory factory) =>
        factory.Services.GetRequiredService<AlertStore>().ListOpenAsync(AlertRules.JobFailed, CancellationToken.None);

    // A run of billing's nightly import, the root span of a trace of its own.
    private static Span Run(string number, string environment, DateTimeOffset start, SpanStatus status) => new(
        number.PadLeft(32, '0'),
        number.PadLeft(16, '0'),
        null,
        "import",
        SpanKind.Internal,
        start,
        TimeSpan.FromSeconds(30),
        status,
        null,
        "billing",
        environment,
        "worker-01",
        new Dictionary<string, string> { ["job.name"] = "nightly-import" },
        new Dictionary<string, string> { ["service.name"] = "billing" },
        [],
        [],
        SpanDropped.None);

    // A failed run of a SQL Server Agent job, its history row of step 0.
    private static ActivityRecord AgentRun(DateTimeOffset at) => new(
        "microsoft.sql_server SQL-PROD-01",
        null,
        at,
        "sqlserver.job",
        "1",
        new Dictionary<string, string>
        {
            ["job_name"] = "Nightly backup",
            ["step_id"] = "0",
            ["step_name"] = "(Job outcome)",
            ["run_status"] = "0",
            ["duration"] = 42.ToString(CultureInfo.InvariantCulture),
        },
        "The job failed.");
}
