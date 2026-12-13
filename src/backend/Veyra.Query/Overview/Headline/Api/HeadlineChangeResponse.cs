namespace Veyra.Query.Overview.Headline.Api;

/// <summary>A change of state since the person last looked at the Overview (ADR 0081), a pin on its timeline.</summary>
/// <param name="At">When it changed.</param>
/// <param name="Kind"><c>opened</c>, <c>resolved</c>, or <c>quiet</c>: an alert opened or resolved, a thing went quiet.</param>
/// <param name="Level">The alert's level, <c>critical</c> or <c>warning</c>; null for a thing that went quiet.</param>
/// <param name="ThingKind">The kind of block it is about, as alerts name it, such as <c>service</c>.</param>
/// <param name="Thing">The block's name.</param>
/// <param name="Rule">The alert's rule; null for a thing that went quiet.</param>
/// <param name="AlertId">The alert, which the pin opens; null for a thing that went quiet.</param>
/// <param name="ThingId">
/// A thing that went quiet, <c>kind:environment:name</c>, whose page the pin opens in its own environment; null for an
/// alert.
/// </param>
public sealed record HeadlineChangeResponse(
    DateTimeOffset At,
    string Kind,
    string? Level,
    string ThingKind,
    string Thing,
    string? Rule,
    Guid? AlertId,
    string? ThingId = null);
