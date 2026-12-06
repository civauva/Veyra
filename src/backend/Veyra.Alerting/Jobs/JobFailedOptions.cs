namespace Veyra.Alerting.Jobs;

/// <summary>
/// Settings of the built-in rule for a traced job whose run failed, bound from the <c>Veyra:Alerting:JobFailed</c>
/// section (ADR 0059).
/// </summary>
/// <remarks>
/// The rule raises a caution on a job whose newest finished runs failed, and clears when a later run succeeds. SQL
/// Server Agent jobs have their own rule, <see cref="MetricRules.DatabaseAgentJobOptions"/>.
/// </remarks>
public sealed class JobFailedOptions
{
    /// <summary>The most failures in a row the setting allows, which is also the most runs the rule reads per job.</summary>
    public const int MostFailuresInARow = 10;

    /// <summary>Whether the rule runs. On by default.</summary>
    public bool Enabled { get; set; } = true;

    /// <summary>
    /// How many of a job's newest finished runs must have failed, one after another, before its alert opens. One by
    /// default: every failure alerts. More quiets a job that fails now and then and recovers by itself, at the cost of
    /// hearing of a real failure that many runs later. An open alert stays open while the newest run still fails.
    /// </summary>
    public int FailuresInARow { get; set; } = 1;
}
