using Veyra.Core.Telemetry;

namespace Veyra.Core.LogQueries;

/// <summary>
/// The property catalog (ADR 0060, section 8): the names of log attributes seen per hour, environment, and block, with
/// up to 20 recent values each. The log writer keeps it as it writes, so the query bar's suggestions never read the
/// records.
/// </summary>
public interface ILogPropertyCatalog
{
    /// <summary>The most a suggestion reads back from the end of its range, so it stays within its budget.</summary>
    public static readonly TimeSpan Reach = TimeSpan.FromHours(24);

    /// <summary>The names seen in the range, most records first.</summary>
    /// <param name="window">
    /// The range, of which the newest <see cref="Reach"/> is read, and the services, environments, and blocks to keep
    /// to; its other filters are left out.
    /// </param>
    /// <param name="prefix">What the names start with, ignoring case; empty for any.</param>
    /// <param name="limit">The most names.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The names, with how many records carried each.</returns>
    Task<IReadOnlyList<LogSuggestion>> NamesAsync(
        LogQuery window,
        string prefix,
        int limit,
        CancellationToken cancellationToken);

    /// <summary>A property's values seen in the range, the most recently seen first.</summary>
    /// <param name="window">The range and the scope, as for <see cref="NamesAsync"/>.</param>
    /// <param name="name">The property.</param>
    /// <param name="prefix">What the values start with, ignoring case; empty for any.</param>
    /// <param name="limit">The most values.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The values.</returns>
    Task<IReadOnlyList<LogSuggestion>> ValuesAsync(
        LogQuery window,
        string name,
        string prefix,
        int limit,
        CancellationToken cancellationToken);
}
