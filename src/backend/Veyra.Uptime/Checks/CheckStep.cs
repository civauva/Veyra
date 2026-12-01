namespace Veyra.Uptime.Checks;

/// <summary>What a run changed: where the check stands now, and whether an outage starts or ends with it.</summary>
/// <param name="Standing">Where the check stands after the run.</param>
/// <param name="OutageStarts">Whether the run made the check down.</param>
/// <param name="OutageEnds">Whether the run brought a down check back up.</param>
internal sealed record CheckStep(CheckStanding Standing, bool OutageStarts, bool OutageEnds);
