using Veyra.Core.Alerts;

namespace Veyra.Query.Things;

/// <summary>
/// Display names (ADR 0072): the names people give things, kept apart from the names everything is filed under, so
/// setting or clearing one never moves data.
/// </summary>
/// <param name="store">Where the names are kept.</param>
/// <param name="clock">The time of a change.</param>
internal sealed class DisplayNameService(DisplayNameStore store, TimeProvider clock)
{
    /// <summary>The longest display name, so it fits a header and a card.</summary>
    public const int MaxLength = 100;

    /// <summary>Lists every display name. The caller keeps those the person may see.</summary>
    /// <param name="cancellationToken">Cancels the query.</param>
    /// <returns>The names.</returns>
    public Task<IReadOnlyList<ThingDisplayName>> ListAsync(CancellationToken cancellationToken) =>
        store.ListAsync(cancellationToken);

    /// <summary>Sets a thing's display name; an empty one clears it.</summary>
    /// <param name="kind">The kind of thing.</param>
    /// <param name="name">Its name as its telemetry spells it.</param>
    /// <param name="displayName">The display name; empty or spaces to clear it.</param>
    /// <param name="changedBy">The Admin who changed it.</param>
    /// <param name="cancellationToken">Cancels the change.</param>
    /// <returns>What the name was and is.</returns>
    /// <exception cref="DisplayNameValidationException">The thing or the name breaks a rule.</exception>
    public async Task<DisplayNameChange> SetAsync(
        AlertBlockKind kind,
        string name,
        string? displayName,
        string changedBy,
        CancellationToken cancellationToken)
    {
        if (!DisplayNameKinds.Takes(kind))
        {
            throw new DisplayNameValidationException(
                "Only a service, a host, a database server, or a container takes a display name.");
        }

        if (string.IsNullOrWhiteSpace(name))
        {
            throw new DisplayNameValidationException("Name the thing the display name is for.");
        }

        var trimmed = displayName?.Trim();
        var after = string.IsNullOrEmpty(trimmed) ? null : trimmed;

        if (after is { Length: > MaxLength })
        {
            throw new DisplayNameValidationException($"A display name has at most {MaxLength} characters.");
        }

        if (after is not null && after.Any(char.IsControl))
        {
            throw new DisplayNameValidationException("A display name is one line of text.");
        }

        var before = await store.SetAsync(kind, name, after, changedBy, clock.GetUtcNow(), cancellationToken);

        return new DisplayNameChange(before, after);
    }
}
