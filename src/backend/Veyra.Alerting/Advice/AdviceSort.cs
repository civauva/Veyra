namespace Veyra.Alerting.Advice;

/// <summary>How the Advice list is ordered (ADR 0067).</summary>
internal enum AdviceSort
{
    /// <summary>
    /// Warnings before advice, then the largest impact, rows without one after those with one, then the newest.
    /// </summary>
    Impact,

    /// <summary>The newest first, by when each row was first found or opened.</summary>
    Newest,
}
