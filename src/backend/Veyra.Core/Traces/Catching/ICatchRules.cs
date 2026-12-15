namespace Veyra.Core.Traces.Catching;

/// <summary>
/// The catch rules of browser apps (ADR 0086). The Ingestion module keeps them, serves them to browsers, and counts
/// what they catch; the Query module lists, makes, and stops them for people.
/// </summary>
public interface ICatchRules
{
    /// <summary>Lists an app's rules that are active or ended in the last day, the newest first.</summary>
    /// <param name="service">The app's service.</param>
    /// <param name="environment">The app's environment.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The rules, with what each caught so far.</returns>
    Task<IReadOnlyList<CatchRule>> ListAsync(string service, string environment, CancellationToken cancellationToken);

    /// <summary>Makes a rule; browsers learn it at their next read of the app's configuration.</summary>
    /// <param name="rule">The rule, checked.</param>
    /// <param name="cancellationToken">Cancels the write.</param>
    /// <returns>
    /// The rule and, for a rule of one browser, its catch code; <see langword="null"/> when the app has as many active
    /// rules as it may.
    /// </returns>
    Task<CreatedCatchRule?> CreateAsync(NewCatchRule rule, CancellationToken cancellationToken);

    /// <summary>Stops a rule at once; it keeps what it caught.</summary>
    /// <param name="id">The rule's ID.</param>
    /// <param name="cancellationToken">Cancels the write.</param>
    /// <returns>The stopped rule, or <see langword="null"/> when there is no such rule.</returns>
    Task<CatchRule?> StopAsync(Guid id, CancellationToken cancellationToken);
}
