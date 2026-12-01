using Veyra.Core.Uptime;
using Veyra.Uptime.Checks;

namespace Veyra.Uptime.Tests.Checks;

public sealed class CheckProgressTests
{
    private static readonly DateTimeOffset _now = new(2026, 12, 1, 10, 0, 0, TimeSpan.Zero);

    private static RunOutcome Ok(DateTimeOffset at) => new(true, at, 120, null, null);

    private static RunOutcome Failed(DateTimeOffset at) => new(false, at, null, "Connection refused", null);

    [Fact]
    public void Apply_FirstSuccess_MakesTheCheckUp()
    {
        var step = CheckProgress.Apply(CheckStanding.New, Ok(_now), failuresToDown: 2);

        Assert.Equal(UptimeState.Up, step.Standing.State);
        Assert.Equal(_now, step.Standing.Since);
        Assert.False(step.OutageStarts);
        Assert.False(step.OutageEnds);
    }

    [Fact]
    public void Apply_FailureBelowTheLimit_KeepsTheStateAndCountsIt()
    {
        var up = new CheckStanding(UptimeState.Up, _now.AddHours(-1), 0);

        var step = CheckProgress.Apply(up, Failed(_now), failuresToDown: 2);

        Assert.Equal(UptimeState.Up, step.Standing.State);
        Assert.Equal(1, step.Standing.Failures);
        Assert.False(step.OutageStarts);
    }

    [Fact]
    public void Apply_FailureReachingTheLimit_MakesItDownAndStartsAnOutage()
    {
        var failing = new CheckStanding(UptimeState.Up, _now.AddHours(-1), 1);

        var step = CheckProgress.Apply(failing, Failed(_now), failuresToDown: 2);

        Assert.Equal(UptimeState.Down, step.Standing.State);
        Assert.Equal(_now, step.Standing.Since);
        Assert.True(step.OutageStarts);
    }

    [Fact]
    public void Apply_FailureWhileDown_KeepsTheOutageGoing()
    {
        var down = new CheckStanding(UptimeState.Down, _now.AddMinutes(-5), 4);

        var step = CheckProgress.Apply(down, Failed(_now), failuresToDown: 2);

        Assert.Equal(UptimeState.Down, step.Standing.State);
        Assert.Equal(_now.AddMinutes(-5), step.Standing.Since);
        Assert.Equal(5, step.Standing.Failures);
        Assert.False(step.OutageStarts);
    }

    [Fact]
    public void Apply_SuccessWhileDown_EndsTheOutage()
    {
        var down = new CheckStanding(UptimeState.Down, _now.AddMinutes(-5), 4);

        var step = CheckProgress.Apply(down, Ok(_now), failuresToDown: 2);

        Assert.Equal(UptimeState.Up, step.Standing.State);
        Assert.Equal(_now, step.Standing.Since);
        Assert.Equal(0, step.Standing.Failures);
        Assert.True(step.OutageEnds);
    }

    [Fact]
    public void Apply_OneFailureAllowed_GoesDownAtOnceEvenFromWaiting()
    {
        var step = CheckProgress.Apply(CheckStanding.New, Failed(_now), failuresToDown: 1);

        Assert.Equal(UptimeState.Down, step.Standing.State);
        Assert.True(step.OutageStarts);
    }

    [Fact]
    public void Apply_SuccessWhileUp_KeepsSinceWhen()
    {
        var up = new CheckStanding(UptimeState.Up, _now.AddHours(-3), 1);

        var step = CheckProgress.Apply(up, Ok(_now), failuresToDown: 2);

        Assert.Equal(_now.AddHours(-3), step.Standing.Since);
        Assert.Equal(0, step.Standing.Failures);
    }
}
