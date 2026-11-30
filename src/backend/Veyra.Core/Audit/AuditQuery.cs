namespace Veyra.Core.Audit;

/// <summary>Which audit records to read: those of a window, filtered on the server, newest first (ADR 0041).</summary>
/// <param name="From">The start of the window, by the records' own time.</param>
/// <param name="To">The end of the window.</param>
/// <param name="Actor">Only this actor, or every one.</param>
/// <param name="Action">Only this action, or with a trailing <c>*</c> every action that starts so; or every one.</param>
/// <param name="Target">Only targets that contain this text, ignoring case; or every one.</param>
/// <param name="Service">Only this application, or every one.</param>
/// <param name="Before">Only records chained before this sequence number, for the next page; or from the newest.</param>
/// <param name="Limit">The most records.</param>
public sealed record AuditQuery(
    DateTimeOffset From,
    DateTimeOffset To,
    string? Actor,
    string? Action,
    string? Target,
    string? Service,
    long? Before,
    int Limit);
