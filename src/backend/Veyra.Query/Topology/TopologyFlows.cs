using Veyra.Core.Security;
using Veyra.Core.Topology;

namespace Veyra.Query.Topology;

/// <summary>
/// Reads a line of the map opened (ADR 0069), from the counts and the sample calls of what it stands for.
/// </summary>
internal static class TopologyFlows
{
    /// <summary>The most steps a line's chart has, whatever the window.</summary>
    public const int MaxSteps = 120;

    /// <summary>The most failed calls answered.</summary>
    public const int MaxFailed = 20;

    /// <summary>The most slow calls answered.</summary>
    public const int MaxSlowest = 10;

    /// <summary>
    /// How long a step is for a window: whole minutes, so the window has at most <see cref="MaxSteps"/>.
    /// </summary>
    /// <param name="window">The window's length.</param>
    /// <returns>The step's length.</returns>
    public static TimeSpan StepFor(TimeSpan window)
    {
        var minutes = Math.Max(1, (int)Math.Ceiling(window.TotalMinutes / MaxSteps));

        return TimeSpan.FromMinutes(minutes);
    }

    /// <summary>
    /// The sample calls as a person may see them (ADR 0047): a database statement named by its text is hidden when
    /// their teams hide SQL text, and why a call failed is kept for those who may see request details.
    /// </summary>
    /// <param name="samples">The sample calls.</param>
    /// <param name="database">Whether the line calls a database.</param>
    /// <param name="access">The person's access.</param>
    /// <returns>The calls to answer.</returns>
    public static List<TopologyFlowCallResponse> Calls(
        IReadOnlyList<CallSample> samples,
        bool database,
        CallerAccess access)
    {
        ArgumentNullException.ThrowIfNull(samples);
        ArgumentNullException.ThrowIfNull(access);

        return
        [
            .. samples.Select(sample => new TopologyFlowCallResponse(
                sample.Start,
                sample.TraceId,
                sample.SpanId,
                sample.DurationMs,
                sample.Failed,
                database && !sample.Summarized && !access.ShowSqlText ? SensitiveData.Hidden : sample.Name,
                sample.Route,
                sample.Status,
                access.ShowRequestDetails ? sample.Message : null)),
        ];
    }
}
