using Veyra.Alerting.Jobs;
using Veyra.Core.Alerts;
using Veyra.Core.Jobs;

namespace Veyra.Alerting.Tests.Jobs;

public class JobFailedRuleTests
{
    private static readonly JobKey _sync = FakeJobOutcomes.Job("CustomerSync", "Nightly sync");

    [Fact]
    public void Judge_NewestFailed_IsACaution()
    {
        var verdict = Judge([JobRunStatus.Failed, JobRunStatus.Succeeded], failuresInARow: 1, open: false);

        Assert.Equal(new JobFailedVerdict(AlertSeverity.Caution, 1), verdict);
    }

    [Fact]
    public void Judge_NewestSucceeded_ClearsWithNoFailure()
    {
        var verdict = Judge([JobRunStatus.Succeeded, JobRunStatus.Failed], failuresInARow: 1, open: true);

        Assert.Equal(new JobFailedVerdict(null, 0), verdict);
    }

    [Theory]
    [InlineData(new[] { JobRunStatus.Failed }, null)]
    [InlineData(new[] { JobRunStatus.Failed, JobRunStatus.Succeeded, JobRunStatus.Failed }, null)]
    [InlineData(new[] { JobRunStatus.Failed, JobRunStatus.Failed, JobRunStatus.Succeeded }, AlertSeverity.Caution)]
    public void Judge_TwoFailuresInARowAsked_OpensOnlyOnTwo(JobRunStatus[] latest, AlertSeverity? expected)
    {
        Assert.Equal(expected, Judge(latest, failuresInARow: 2, open: false)!.Severity);
    }

    [Fact]
    public void Judge_OpenAlertAndNewestStillFailed_KeepsTheCautionWithFewerInARow()
    {
        var verdict = Judge([JobRunStatus.Failed, JobRunStatus.Succeeded], failuresInARow: 3, open: true);

        Assert.Equal(new JobFailedVerdict(AlertSeverity.Caution, 1), verdict);
    }

    [Fact]
    public void Judge_NoFinishedRunInTheWindowButRanInTheMonth_JudgesNothing()
    {
        Assert.Null(Judge([], failuresInARow: 1, open: true, ran: true));
    }

    [Fact]
    public void Judge_OpenAlertOfAJobThatNoLongerRuns_ClosesKeepingTheLastMeasurement()
    {
        var verdict = Judge([], failuresInARow: 1, open: true, ran: false);

        Assert.Equal(new JobFailedVerdict(null, null), verdict);
    }

    [Fact]
    public void Judge_NoAlertAndNoRun_JudgesNothing()
    {
        Assert.Null(Judge([], failuresInARow: 1, open: false, ran: false));
    }

    private static JobFailedVerdict? Judge(
        JobRunStatus[] latest,
        int failuresInARow,
        bool open,
        bool ran = true) =>
        JobFailedRule.Judge(new JobOutcome(_sync, latest, ran), failuresInARow, open);
}
