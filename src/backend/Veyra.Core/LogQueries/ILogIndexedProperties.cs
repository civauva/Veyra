namespace Veyra.Core.LogQueries;

/// <summary>
/// The indexed properties (ADR 0063): Veyra chooses them from the queries people run, within a budget, and an Admin
/// may pin a property so it is always indexed or forbid one so it never is. Storage builds an index for each on every
/// day of logs, and the planner treats a property's terms as indexed once every day of a query's range has its index.
/// </summary>
public interface ILogIndexedProperties
{
    /// <summary>
    /// The properties whose index exists on every day of a range, from memory, so planning costs nothing.
    /// </summary>
    /// <param name="since">The start of the range.</param>
    /// <param name="until">The end of the range.</param>
    /// <returns>Each such property with its kind; the others are checked terms on this range.</returns>
    IReadOnlyDictionary<string, LogPropertyKind> ReadyFor(DateTimeOffset since, DateTimeOffset until);

    /// <summary>
    /// Every chosen property with its kind and when it was chosen, from memory: the log writer counts their values and
    /// sketches their numbers from then on (ADR 0060 section 8), whether or not their indexes are built.
    /// </summary>
    IReadOnlyList<LogChosenProperty> Chosen { get; }

    /// <summary>
    /// Where a property stands in the choice, from memory, so a refused query's hint can say what Veyra will do.
    /// </summary>
    /// <param name="name">The property.</param>
    /// <param name="since">The start of the query's range.</param>
    /// <param name="until">The end of the query's range.</param>
    /// <returns>Its standing.</returns>
    LogPropertyStanding StandingOf(string name, DateTimeOffset since, DateTimeOffset until);

    /// <summary>Reads the choice as Settings → Logs shows it.</summary>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The indexed properties, the candidates, the forbidden properties, and the budget.</returns>
    Task<LogPropertyReadout> ReadAsync(CancellationToken cancellationToken);

    /// <summary>
    /// Pins a property, so it is always indexed; its indexes are built in the background, newest day first. Pinning a
    /// property chosen automatically keeps it; pinning a forbidden one allows it.
    /// </summary>
    /// <param name="name">The attribute's key, valid by <see cref="LogPropertyNames.IsValid"/>.</param>
    /// <param name="kind">How its values are indexed.</param>
    /// <param name="by">Who pins it.</param>
    /// <param name="cancellationToken">Cancels the change.</param>
    /// <returns>Whether it was pinned, or why not.</returns>
    Task<LogPropertyChange> PinAsync(
        string name,
        LogPropertyKind kind,
        string by,
        CancellationToken cancellationToken);

    /// <summary>
    /// Unpins a property. Its indexes are dropped in the background, unless queries ask for it enough that Veyra
    /// chooses it again.
    /// </summary>
    /// <param name="name">The attribute's key.</param>
    /// <param name="cancellationToken">Cancels the change.</param>
    /// <returns><see langword="false"/> when it was not pinned.</returns>
    Task<bool> UnpinAsync(string name, CancellationToken cancellationToken);

    /// <summary>Forbids indexing a property: it is never chosen, and its indexes, pinned or not, are dropped.</summary>
    /// <param name="name">The attribute's key, valid by <see cref="LogPropertyNames.IsValid"/>.</param>
    /// <param name="by">Who forbids it.</param>
    /// <param name="cancellationToken">Cancels the change.</param>
    /// <returns><see langword="false"/> when it was forbidden already.</returns>
    Task<bool> ForbidAsync(string name, string by, CancellationToken cancellationToken);

    /// <summary>Allows a forbidden property to be chosen again.</summary>
    /// <param name="name">The attribute's key.</param>
    /// <param name="cancellationToken">Cancels the change.</param>
    /// <returns><see langword="false"/> when it was not forbidden.</returns>
    Task<bool> AllowAsync(string name, CancellationToken cancellationToken);
}
