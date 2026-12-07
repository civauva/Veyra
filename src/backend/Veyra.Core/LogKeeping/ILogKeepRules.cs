namespace Veyra.Core.LogKeeping;

/// <summary>
/// The keep rules, which the Storage module keeps and applies before a day of logs is dropped for its age (ADR 0060
/// section 7). Admins edit them on Settings → Logs.
/// </summary>
public interface ILogKeepRules
{
    /// <summary>The rules, in order.</summary>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The rules.</returns>
    Task<IReadOnlyList<LogKeepRule>> ListAsync(CancellationToken cancellationToken);

    /// <summary>
    /// Replaces every rule with these, in this order. Lines already kept keep their days; the next day dropped for its
    /// age is copied by these. The caller has checked them with <see cref="LogKeepingRules.KeepProblem"/>.
    /// </summary>
    /// <param name="rules">The rules, at most <see cref="LogKeepingRules.MostKeepRules"/>.</param>
    /// <param name="cancellationToken">Cancels the save.</param>
    /// <returns>A task that completes when the rules are saved.</returns>
    Task SaveAsync(IReadOnlyList<LogKeepRule> rules, CancellationToken cancellationToken);
}
