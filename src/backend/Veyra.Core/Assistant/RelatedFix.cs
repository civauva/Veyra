namespace Veyra.Core.Assistant;

/// <summary>
/// Who may act on one open alert on a thing (ADR 0070). Its meaning and fix steps are its rule's guidance (ADR 0061),
/// which the app already holds for every rule.
/// </summary>
/// <param name="Alert">The alert's ID, for its link.</param>
/// <param name="Rule">The rule's name, such as <c>db-backup-age</c>.</param>
/// <param name="Part">The part of the thing it is about, such as a database; <see langword="null"/> for all of it.</param>
/// <param name="Title">What is wrong, as its notifications say it.</param>
/// <param name="Severity"><c>Critical</c>, <c>Warning</c>, or <c>Advice</c>.</param>
/// <param name="MayAct">Whether the person may act on the alert: acknowledge or ignore it.</param>
/// <param name="Who">Who may act on it, for a person who may not; <see langword="null"/> when they may.</param>
public sealed record RelatedFix(
    Guid Alert,
    string Rule,
    string? Part,
    string Title,
    string Severity,
    bool MayAct,
    string? Who);
