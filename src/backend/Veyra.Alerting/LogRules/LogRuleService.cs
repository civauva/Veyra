using Microsoft.Extensions.Options;
using Veyra.Core.Audit;

namespace Veyra.Alerting.LogRules;

/// <summary>
/// Every change to the alert rules on log queries (ADR 0060 section 5): kept to at most
/// <see cref="AlertingOptions.MaxLogRules"/> rules, written to the audit trail (ADR 0041), and handed to the log writer
/// at once, so a saved rule counts from the next batch rather than from the next check.
/// </summary>
/// <param name="store">The rules.</param>
/// <param name="book">The rules as Veyra uses them, read again after every change.</param>
/// <param name="audit">The audit trail.</param>
/// <param name="clock">The time of a change.</param>
/// <param name="options">The Alerting settings with the most rules.</param>
internal sealed class LogRuleService(
    LogRuleStore store,
    LogRuleBook book,
    IAuditWriter audit,
    TimeProvider clock,
    IOptionsMonitor<AlertingOptions> options)
{
    /// <summary>The most rules Veyra keeps, as the setting is now.</summary>
    public int MaxRules => options.CurrentValue.MaxLogRules;

    /// <summary>Every rule, with whether its query still parses.</summary>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The rules by name.</returns>
    public Task<IReadOnlyList<LogRuleState>> ListAsync(CancellationToken cancellationToken) =>
        book.RefreshAsync(cancellationToken);

    /// <summary>One rule.</summary>
    /// <param name="id">The rule's ID.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The rule, or null when there is none with the ID.</returns>
    public async Task<LogRuleState?> FindAsync(Guid id, CancellationToken cancellationToken) =>
        (await book.RefreshAsync(cancellationToken)).FirstOrDefault(state => state.Rule.Id == id);

    /// <summary>Saves a new rule.</summary>
    /// <param name="draft">The rule, checked.</param>
    /// <param name="actor">Who saved it.</param>
    /// <param name="cancellationToken">Cancels the write.</param>
    /// <returns>The rule as saved.</returns>
    /// <exception cref="AlertingValidationException">There are as many rules as the setting allows.</exception>
    /// <exception cref="AlertingConflictException">Another rule has the name.</exception>
    public async Task<LogRuleState> CreateAsync(LogRuleDraft draft, string actor, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(draft);

        var most = MaxRules;

        if (await store.CountAsync(cancellationToken) >= most)
        {
            throw new AlertingValidationException(
                $"Veyra keeps at most {most} rules on log queries, as set on Settings. Delete one that is no longer "
                + "needed first, or raise the setting.");
        }

        var rule = await store.CreateAsync(draft, clock.GetUtcNow(), actor, cancellationToken);

        await WriteAsync(
            VeyraAudit.LogRuleCreated,
            actor,
            rule,
            $"{actor} made the log rule {rule.Name} on {rule.Query}.",
            cancellationToken);

        return await StateAsync(rule.Id, cancellationToken);
    }

    /// <summary>Changes a rule. A changed query or environment starts a new version, which counts from zero.</summary>
    /// <param name="id">The rule's ID.</param>
    /// <param name="draft">The rule as it should be, checked.</param>
    /// <param name="actor">Who changed it.</param>
    /// <param name="cancellationToken">Cancels the write.</param>
    /// <returns>The rule as saved, or null when there is none with the ID.</returns>
    /// <exception cref="AlertingConflictException">Another rule has the name.</exception>
    public async Task<LogRuleState?> UpdateAsync(
        Guid id,
        LogRuleDraft draft,
        string actor,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(draft);

        if (await store.UpdateAsync(id, draft, clock.GetUtcNow(), actor, cancellationToken) is not { } rule)
        {
            return null;
        }

        await WriteAsync(
            VeyraAudit.LogRuleChanged,
            actor,
            rule,
            $"{actor} changed the log rule {rule.Name}, now version {rule.Version} on {rule.Query}.",
            cancellationToken);

        return await StateAsync(rule.Id, cancellationToken);
    }

    /// <summary>Deletes a rule. Its open alert resolves at the next check.</summary>
    /// <param name="id">The rule's ID.</param>
    /// <param name="actor">Who deleted it.</param>
    /// <param name="cancellationToken">Cancels the write.</param>
    /// <returns>True when there was a rule with the ID.</returns>
    public async Task<bool> DeleteAsync(Guid id, string actor, CancellationToken cancellationToken)
    {
        if (await store.FindAsync(id, cancellationToken) is not { } rule
            || !await store.DeleteAsync(id, cancellationToken))
        {
            return false;
        }

        await book.RefreshAsync(cancellationToken);
        await WriteAsync(
            VeyraAudit.LogRuleDeleted,
            actor,
            rule,
            $"{actor} deleted the log rule {rule.Name}.",
            cancellationToken);

        return true;
    }

    // Reads the rules again, which hands them to the log writer, and returns the one just saved.
    private async Task<LogRuleState> StateAsync(Guid id, CancellationToken cancellationToken) =>
        (await book.RefreshAsync(cancellationToken)).First(state => state.Rule.Id == id);

    private Task WriteAsync(
        string action,
        string actor,
        LogRule rule,
        string text,
        CancellationToken cancellationToken) =>
        audit.WriteAsync(
            [
                new AuditRecord(
                    clock.GetUtcNow(),
                    VeyraAudit.Service,
                    rule.Environment,
                    action,
                    actor,
                    $"log rule {rule.Name}",
                    "success",
                    text,
                    null,
                    null,
                    new Dictionary<string, string> { ["enduser.id"] = actor, ["veyra.rule"] = rule.Key },
                    new Dictionary<string, string> { ["service.name"] = VeyraAudit.Service }),
            ],
            cancellationToken);
}
