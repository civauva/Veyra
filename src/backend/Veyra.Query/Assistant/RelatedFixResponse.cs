namespace Veyra.Query.Assistant;

/// <summary>Who may act on one open alert on a thing (ADR 0070); its steps are its rule's guidance.</summary>
/// <param name="Alert">The alert's ID.</param>
/// <param name="Rule">The rule's name.</param>
/// <param name="Part">The part of the thing it is about; null for all of it.</param>
/// <param name="Title">What is wrong.</param>
/// <param name="Severity"><c>Critical</c>, <c>Warning</c>, or <c>Advice</c>.</param>
/// <param name="MayAct">Whether the person may acknowledge or ignore it.</param>
/// <param name="Who">Who may, for a person who may not; null when they may.</param>
public sealed record RelatedFixResponse(
    Guid Alert,
    string Rule,
    string? Part,
    string Title,
    string Severity,
    bool MayAct,
    string? Who);
