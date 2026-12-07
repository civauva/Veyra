namespace Veyra.Core.LogQueries;

/// <summary>Counts and measures log lines by fields (ADR 0060 section 8), for Explore's groupings.</summary>
public interface ILogGroups
{
    /// <summary>
    /// Where a grouping would be counted: from the counts kept as lines are written, over any range without reading
    /// the lines, or from the lines, only over at most <see cref="LogGroupRequest.MaxRecordsWindow"/>.
    /// </summary>
    /// <param name="request">The grouping.</param>
    /// <param name="cancellationToken">Cancels the read of when the counts began.</param>
    /// <returns>
    /// <see cref="LogGroupSource.Counts"/> when its filters and fields are what the counts keep and the counts cover
    /// its window; <see cref="LogGroupSource.Records"/> when its window is short enough to read the lines; otherwise
    /// <see langword="null"/>, and the grouping is refused.
    /// </returns>
    Task<LogGroupSource?> SourceAsync(LogGroupRequest request, CancellationToken cancellationToken);

    /// <summary>Counts a grouping from where <see cref="SourceAsync"/> says.</summary>
    /// <param name="request">
    /// The grouping; one read from the lines must be checked against the budget first.
    /// </param>
    /// <param name="cancellationToken">Cancels the counting.</param>
    /// <returns>The groups and the chart.</returns>
    /// <exception cref="InvalidOperationException">The grouping can be counted from neither.</exception>
    Task<LogGroupResult> GroupAsync(LogGroupRequest request, CancellationToken cancellationToken);
}
