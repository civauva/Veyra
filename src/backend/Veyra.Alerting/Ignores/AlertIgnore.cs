using Veyra.Core.Alerts;

namespace Veyra.Alerting.Ignores;

/// <summary>
/// A rule ignored on one target, on one part of it or on every part, from <c>alerting.alert_ignore</c> (ADR 0031).
/// While it holds, the rule opens no alert for what it covers.
/// </summary>
/// <param name="Id">The ignore's ID.</param>
/// <param name="Rule">The rule's name, such as <c>disk-space</c>.</param>
/// <param name="Kind">The kind of block it is about.</param>
/// <param name="Name">The block's name, as alerts store it.</param>
/// <param name="Part">The part, such as a disk; <see langword="null"/> for every part of the block.</param>
/// <param name="Until">When it ends; <see langword="null"/> until someone undoes it.</param>
/// <param name="CreatedAt">When it was made.</param>
/// <param name="CreatedById">The user who made it, when the session names one.</param>
/// <param name="CreatedByName">The name of the person who made it.</param>
internal sealed record AlertIgnore(
    Guid Id,
    string Rule,
    AlertBlockKind Kind,
    string Name,
    string? Part,
    DateTimeOffset? Until,
    DateTimeOffset CreatedAt,
    Guid? CreatedById,
    string CreatedByName)
{
    /// <summary>Whether the ignore still holds at a time.</summary>
    /// <param name="now">The time.</param>
    /// <returns><see langword="true"/> until its end.</returns>
    public bool HoldsAt(DateTimeOffset now) => Until is null || Until > now;

    /// <summary>Whether the ignore covers a rule's line at a time.</summary>
    /// <remarks>The environment does not matter: people ignore a server, not a server in an environment.</remarks>
    /// <param name="rule">The rule.</param>
    /// <param name="subject">What the line is about.</param>
    /// <param name="now">The time.</param>
    /// <returns><see langword="true"/> when the rule's alert for the subject must not open.</returns>
    public bool Covers(string rule, AlertSubject subject, DateTimeOffset now)
    {
        ArgumentNullException.ThrowIfNull(subject);

        return HoldsAt(now)
            && string.Equals(rule, Rule, StringComparison.Ordinal)
            && subject.Kind == Kind
            && string.Equals(subject.Name, Name, StringComparison.Ordinal)
            && (Part is null || string.Equals(subject.Part, Part, StringComparison.Ordinal));
    }
}
