using Veyra.Alerting.Ignores;
using Veyra.Core.Alerts;

namespace Veyra.Alerting.Api;

/// <summary>A rule ignored on one target (ADR 0031).</summary>
/// <param name="Id">The ignore's ID, to undo it.</param>
/// <param name="Rule">The rule's name.</param>
/// <param name="Kind">The kind of block: <c>service</c>, <c>host</c>, <c>database</c>, or <c>container</c>.</param>
/// <param name="Name">The block's name.</param>
/// <param name="Part">The part it covers; <see langword="null"/> for every part.</param>
/// <param name="Until">When it ends; <see langword="null"/> until someone undoes it.</param>
/// <param name="At">When it was made.</param>
/// <param name="By">Who made it.</param>
public sealed record AlertIgnoreResponse(
    Guid Id,
    string Rule,
    string Kind,
    string Name,
    string? Part,
    DateTimeOffset? Until,
    DateTimeOffset At,
    string By)
{
    /// <summary>Describes an ignore for the API.</summary>
    /// <param name="ignore">The ignore.</param>
    /// <returns>The response.</returns>
    internal static AlertIgnoreResponse From(AlertIgnore ignore) => new(
        ignore.Id,
        ignore.Rule,
        AlertSubject.KindNameOf(ignore.Kind),
        ignore.Name,
        ignore.Part,
        ignore.Until,
        ignore.CreatedAt,
        ignore.CreatedByName);
}
