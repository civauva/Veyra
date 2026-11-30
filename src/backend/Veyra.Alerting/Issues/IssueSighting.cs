namespace Veyra.Alerting.Issues;

/// <summary>What one batch of records added to one issue, before it is stored (VEY-98).</summary>
/// <param name="Environment">The environment; empty for none.</param>
/// <param name="Fingerprint">The issue's fingerprint.</param>
/// <param name="Service">The service.</param>
/// <param name="Type">The exception's type.</param>
/// <param name="Function">The function, or <see langword="null"/>.</param>
/// <param name="Message">The message with its values taken out.</param>
/// <param name="FirstSeen">The earliest error of the batch.</param>
/// <param name="LastSeen">The latest.</param>
/// <param name="FirstVersion">The release of the earliest error with one.</param>
/// <param name="LastVersion">The release of the latest error with one.</param>
/// <param name="Count">How many errors.</param>
/// <param name="Hours">Errors per hour.</param>
/// <param name="Users">The users, with when each was last met.</param>
/// <param name="Routes">The routes, with how often and when last.</param>
internal sealed record IssueSighting(
    string Environment,
    string Fingerprint,
    string Service,
    string Type,
    string? Function,
    string Message,
    DateTimeOffset FirstSeen,
    DateTimeOffset LastSeen,
    string? FirstVersion,
    string? LastVersion,
    int Count,
    IReadOnlyDictionary<DateTimeOffset, int> Hours,
    IReadOnlyDictionary<string, DateTimeOffset> Users,
    IReadOnlyDictionary<string, (int Count, DateTimeOffset LastSeen)> Routes);
