using Veyra.Core.Uptime;

namespace Veyra.Uptime.Checks;

/// <summary>
/// Moves a check between up and down (ADR 0049): it is down after as many failures in a row as it allows, and up again
/// at its first success.
/// </summary>
internal static class CheckProgress
{
    /// <summary>Applies one run to where a check stands.</summary>
    /// <param name="current">Where the check stood before the run.</param>
    /// <param name="outcome">What the run found.</param>
    /// <param name="failuresToDown">Failures in a row that make the check down.</param>
    /// <returns>Where it stands now, and whether an outage starts or ends.</returns>
    public static CheckStep Apply(CheckStanding current, RunOutcome outcome, int failuresToDown)
    {
        ArgumentNullException.ThrowIfNull(current);
        ArgumentNullException.ThrowIfNull(outcome);

        if (outcome.Ok)
        {
            return current.State == UptimeState.Up
                ? new CheckStep(current with { Failures = 0 }, false, false)
                : new CheckStep(
                    new CheckStanding(UptimeState.Up, outcome.At, 0),
                    false,
                    current.State == UptimeState.Down);
        }

        var failures = current.Failures + 1;

        if (current.State == UptimeState.Down)
        {
            return new CheckStep(current with { Failures = failures }, false, false);
        }

        if (failures >= failuresToDown)
        {
            return new CheckStep(new CheckStanding(UptimeState.Down, outcome.At, failures), true, false);
        }

        return new CheckStep(current with { Failures = failures }, false, false);
    }
}
