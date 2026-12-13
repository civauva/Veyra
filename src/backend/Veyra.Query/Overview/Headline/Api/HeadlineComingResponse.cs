namespace Veyra.Query.Overview.Headline.Api;

/// <summary>Something that is not a problem yet but will be (ADR 0081), under Coming up on the Overview.</summary>
/// <param name="Kind"><c>disk</c> or <c>certificate</c>.</param>
/// <param name="ThingKind">The kind of thing it is on: <c>host</c> for a disk, <c>check</c> for a certificate.</param>
/// <param name="Name">The host or the check, as named.</param>
/// <param name="Environment">A check's environment; null for a host, which belongs to none.</param>
/// <param name="CheckId">A check's id, to open it; null for a disk.</param>
/// <param name="Title">What it is, such as <c>Disk D: on sql-prod-01</c>.</param>
/// <param name="Detail">When it becomes a problem, such as <c>full in about 6 days at this pace</c>.</param>
/// <param name="Days">How many days until then, for the order and the colour.</param>
public sealed record HeadlineComingResponse(
    string Kind,
    string ThingKind,
    string Name,
    string? Environment,
    Guid? CheckId,
    string Title,
    string Detail,
    double Days);
