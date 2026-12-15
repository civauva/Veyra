using Veyra.Alerting.NotReporting;
using Veyra.Core.Alerts;

namespace Veyra.Alerting.Tests.NotReporting;

/// <summary>When a server or host that stopped reporting raises an alert, and how loud (VEY-249).</summary>
public class NotReportingRuleTests
{
    private static readonly DateTimeOffset _now = new(2026, 12, 15, 10, 47, 0, TimeSpan.Zero);

    private static readonly DateTimeOffset _longKnown = _now.AddDays(-30);

    [Theory]
    [InlineData(NotReportingCause.NoFigures)]
    [InlineData(NotReportingCause.Unreachable)]
    [InlineData(NotReportingCause.AgentStopped)]
    public void Evaluate_SilentFiveMinutes_IsCritical(NotReportingCause cause)
    {
        var severity = NotReportingRule.Evaluate(_now.AddMinutes(-5), _longKnown, cause, false, _now);

        Assert.Equal(AlertSeverity.Critical, severity);
    }

    [Theory]
    [InlineData(NotReportingCause.Refused)]
    [InlineData(NotReportingCause.NotSetUp)]
    public void Evaluate_ServerReachedButRefused_IsAWarning(NotReportingCause cause)
    {
        var severity = NotReportingRule.Evaluate(_now.AddMinutes(-6), _longKnown, cause, false, _now);

        Assert.Equal(AlertSeverity.Warning, severity);
    }

    [Fact]
    public void Evaluate_SilentUnderFiveMinutes_OpensNothing()
    {
        var severity = NotReportingRule.Evaluate(
            _now.AddMinutes(-4).AddSeconds(-59),
            _longKnown,
            NotReportingCause.NoFigures,
            false,
            _now);

        Assert.Null(severity);
    }

    [Fact]
    public void Evaluate_OpenAlertWhileFiguresAreThreeMinutesOld_StaysOpen()
    {
        var severity = NotReportingRule.Evaluate(_now.AddMinutes(-3), _longKnown, NotReportingCause.NoFigures, true, _now);

        Assert.Equal(AlertSeverity.Critical, severity);
    }

    [Fact]
    public void Evaluate_OpenAlertOnceFiguresArriveAgain_Closes()
    {
        var severity = NotReportingRule.Evaluate(_now.AddMinutes(-1), _longKnown, NotReportingCause.NoFigures, true, _now);

        Assert.Null(severity);
    }

    [Fact]
    public void Evaluate_ServerAddedNineMinutesAgoThatNeverSent_OpensNothingYet()
    {
        var severity = NotReportingRule.Evaluate(null, _now.AddMinutes(-9), NotReportingCause.NoFigures, false, _now);

        Assert.Null(severity);
    }

    [Fact]
    public void Evaluate_ServerAddedTenMinutesAgoThatNeverSent_IsCritical()
    {
        var severity = NotReportingRule.Evaluate(null, _now.AddMinutes(-10), NotReportingCause.Unreachable, false, _now);

        Assert.Equal(AlertSeverity.Critical, severity);
    }

    [Fact]
    public void Evaluate_ServerChangedRecentlyThatWentSilentBefore_WaitsTenMinutesFromTheChange()
    {
        var severity = NotReportingRule.Evaluate(
            _now.AddHours(-1),
            _now.AddMinutes(-3),
            NotReportingCause.Unreachable,
            false,
            _now);

        Assert.Null(severity);
    }

    [Fact]
    public void Evaluate_SilentForMoreThanADayBeforeAnyAlert_OpensNothing()
    {
        var severity = NotReportingRule.Evaluate(_now.AddDays(-2), _longKnown, NotReportingCause.NoFigures, false, _now);

        Assert.Null(severity);
    }

    [Fact]
    public void Evaluate_OpenAlertSilentForMoreThanADay_StaysOpen()
    {
        var severity = NotReportingRule.Evaluate(_now.AddDays(-2), _longKnown, NotReportingCause.NoFigures, true, _now);

        Assert.Equal(AlertSeverity.Critical, severity);
    }

    [Fact]
    public void MinutesSilent_SinceTheLastFigures_IsWholeMinutes()
    {
        Assert.Equal(7, NotReportingRule.MinutesSilent(_now.AddMinutes(-7).AddSeconds(-40), _longKnown, _now));
        Assert.Equal(12, NotReportingRule.MinutesSilent(null, _now.AddMinutes(-12), _now));
    }
}
