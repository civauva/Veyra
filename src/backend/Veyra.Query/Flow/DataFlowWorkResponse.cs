namespace Veyra.Query.Flow;

/// <summary>One piece of Veyra's background work (ADR 0045).</summary>
/// <param name="Id">A stable ID, such as alert-evaluation.</param>
/// <param name="Name">Its name for people.</param>
/// <param name="Schedule">How often it runs, such as "every 30 s".</param>
/// <param name="LastRunAt">When it last finished, or null before its first run.</param>
/// <param name="Detail">What its last run said, or null.</param>
/// <param name="State">caution after a failed or overdue run, unknown before the first, ok otherwise.</param>
public sealed record DataFlowWorkResponse(
    string Id,
    string Name,
    string Schedule,
    DateTimeOffset? LastRunAt,
    string? Detail,
    string State);
