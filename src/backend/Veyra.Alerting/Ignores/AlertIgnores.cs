using Veyra.Alerting.Alerts;
using Veyra.Core.Alerts;

namespace Veyra.Alerting.Ignores;

/// <summary>
/// The ignores that hold (ADR 0031), kept in memory so the rule run checks a line without a query, and the changes
/// people make to them. The memory is read again at the start of every run and after every change.
/// </summary>
/// <param name="store">Where the ignores are kept.</param>
/// <param name="alerts">Ends the open alerts a new ignore covers.</param>
/// <param name="clock">The clock that decides what now is.</param>
internal sealed class AlertIgnores(AlertIgnoreStore store, AlertStore alerts, TimeProvider clock)
{
    private volatile IReadOnlyList<AlertIgnore> _holding = [];

    /// <summary>Finds the ignore that covers a rule's line, from memory.</summary>
    /// <param name="rule">The rule.</param>
    /// <param name="subject">What the line is about.</param>
    /// <param name="now">The time of the evaluation.</param>
    /// <returns>The ignore, or <see langword="null"/> when the line is judged as usual.</returns>
    public AlertIgnore? Covering(string rule, AlertSubject subject, DateTimeOffset now) =>
        _holding.FirstOrDefault(ignore => ignore.Covers(rule, subject, now));

    /// <summary>Drops the ignores that ended and reads the others into memory.</summary>
    /// <param name="cancellationToken">Cancels the reads.</param>
    /// <returns>A task that completes when the memory is current.</returns>
    public async Task RefreshAsync(CancellationToken cancellationToken)
    {
        var now = clock.GetUtcNow();

        await store.DeleteEndedAsync(now, cancellationToken);
        _holding = await store.ListAsync(now, null, null, null, cancellationToken);
    }

    /// <summary>Lists the ignores that hold, the newest first.</summary>
    /// <param name="rule">Only the ignores of this rule.</param>
    /// <param name="kind">Only the ignores of this kind of block.</param>
    /// <param name="name">Only the ignores of this block.</param>
    /// <param name="cancellationToken">Cancels the query.</param>
    /// <returns>The ignores.</returns>
    public Task<IReadOnlyList<AlertIgnore>> ListAsync(
        string? rule,
        AlertBlockKind? kind,
        string? name,
        CancellationToken cancellationToken) =>
        store.ListAsync(clock.GetUtcNow(), rule, kind, name, cancellationToken);

    /// <summary>
    /// Makes an ignore and ends at once the open alerts it covers, as ignored: nothing was fixed, so no resolved
    /// message is sent.
    /// </summary>
    /// <param name="ignore">The ignore.</param>
    /// <param name="cancellationToken">Cancels the writes.</param>
    /// <returns>The ignore as stored.</returns>
    public async Task<AlertIgnore> IgnoreAsync(AlertIgnore ignore, CancellationToken cancellationToken)
    {
        var saved = await store.SaveAsync(ignore, cancellationToken);
        var now = clock.GetUtcNow();

        if (saved.HoldsAt(now))
        {
            foreach (var alert in await alerts.ListOpenOfRuleAndBlockAsync(
                saved.Rule,
                saved.Kind,
                saved.Name,
                cancellationToken))
            {
                if (saved.Covers(alert.Rule, alert.Subject, now))
                {
                    await alerts.IgnoreAsync(alert.Id, saved.CreatedByName, now, cancellationToken);
                }
            }
        }

        await RefreshAsync(cancellationToken);

        return saved;
    }

    /// <summary>Undoes an ignore. The next rule run judges its lines again.</summary>
    /// <param name="id">The ignore's ID.</param>
    /// <param name="cancellationToken">Cancels the delete.</param>
    /// <returns><see langword="false"/> when no ignore has this ID.</returns>
    public async Task<bool> StopAsync(Guid id, CancellationToken cancellationToken)
    {
        var deleted = await store.DeleteAsync(id, cancellationToken);

        await RefreshAsync(cancellationToken);

        return deleted;
    }
}
