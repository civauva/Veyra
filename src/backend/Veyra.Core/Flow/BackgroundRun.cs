namespace Veyra.Core.Flow;

/// <summary>One finished run of a piece of Veyra's background work (ADR 0045).</summary>
/// <param name="Id">A stable ID, such as <c>alert-evaluation</c>.</param>
/// <param name="Name">Its name for people, such as "Alert evaluation".</param>
/// <param name="Every">How often it runs; overdue after two intervals.</param>
/// <param name="At">When the run finished.</param>
/// <param name="Succeeded">Whether it did its work; a failure is logged by the work itself.</param>
/// <param name="Detail">What the run says in a few words, such as "1 retrying", or <see langword="null"/>.</param>
/// <param name="Counts">Figures other screens show, such as <c>pending</c> and <c>retrying</c>, or null.</param>
public sealed record BackgroundRun(
    string Id,
    string Name,
    TimeSpan Every,
    DateTimeOffset At,
    bool Succeeded,
    string? Detail = null,
    IReadOnlyDictionary<string, long>? Counts = null);
