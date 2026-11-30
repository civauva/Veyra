namespace Veyra.Alerting.Issues;

/// <summary>Errors of one kind from one place in one environment (VEY-98, ADR 0036).</summary>
/// <param name="Id">The issue's ID.</param>
/// <param name="Environment">The environment; empty for records that name none.</param>
/// <param name="Fingerprint">What makes the errors one issue: 32 hexadecimal characters.</param>
/// <param name="Service">The service.</param>
/// <param name="Type">The exception's type.</param>
/// <param name="Function">The function it was caught in, or <see langword="null"/>.</param>
/// <param name="Message">The message with its values taken out.</param>
/// <param name="FirstSeen">When its first error happened.</param>
/// <param name="LastSeen">When its latest error happened.</param>
/// <param name="FirstVersion">The release of its first error, or <see langword="null"/>.</param>
/// <param name="LastVersion">The release of its latest error, or <see langword="null"/>.</param>
/// <param name="Occurrences">Its errors in all, as long as it has been kept.</param>
/// <param name="State">Open, resolved, or ignored.</param>
/// <param name="StateChangedAt">When someone last resolved, ignored, or reopened it.</param>
/// <param name="StateChangedBy">Who did.</param>
/// <param name="ResolvedVersion">The release that was the latest when it was resolved.</param>
/// <param name="RegressedAt">When it was seen again after being resolved, or <see langword="null"/>.</param>
/// <param name="RegressedVersion">The release it came back in.</param>
public sealed record Issue(
    long Id,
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
    long Occurrences,
    IssueState State,
    DateTimeOffset? StateChangedAt,
    string? StateChangedBy,
    string? ResolvedVersion,
    DateTimeOffset? RegressedAt,
    string? RegressedVersion);
