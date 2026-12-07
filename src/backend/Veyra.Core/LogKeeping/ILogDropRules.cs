namespace Veyra.Core.LogKeeping;

/// <summary>
/// The drop rules, which the Ingestion module keeps and applies as lines arrive (ADR 0060 section 7). Admins edit
/// them on Settings → Logs.
/// </summary>
public interface ILogDropRules
{
    /// <summary>The rules, in order.</summary>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The rules.</returns>
    Task<IReadOnlyList<LogDropRule>> ListAsync(CancellationToken cancellationToken);

    /// <summary>
    /// Replaces every rule with these, in this order, and applies them to the next lines that arrive. The caller has
    /// checked them with <see cref="LogKeepingRules.DropProblem"/>.
    /// </summary>
    /// <param name="rules">The rules, at most <see cref="LogKeepingRules.MostDropRules"/>.</param>
    /// <param name="cancellationToken">Cancels the save.</param>
    /// <returns>A task that completes when the rules are saved and applied.</returns>
    Task SaveAsync(IReadOnlyList<LogDropRule> rules, CancellationToken cancellationToken);
}
