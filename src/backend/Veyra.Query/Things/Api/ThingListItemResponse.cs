namespace Veyra.Query.Things.Api;

/// <summary>One thing on Inventory's list (ADR 0058).</summary>
/// <param name="Id">
/// The thing's ID, <c>kind:environment:name</c>, as its page, its pin, and <c>GET /api/v1/things/states</c> name it.
/// </param>
/// <param name="Kind"><c>service</c>, <c>database</c>, <c>host</c>, <c>container</c>, <c>job</c>, or <c>check</c>.</param>
/// <param name="Name">
/// The name its page addresses it by: a database server's engine and server, a job's ID, a check's ID.
/// </param>
/// <param name="Label">The name a person knows it by.</param>
/// <param name="Detail">
/// Where it is: a container's host, a job's service or server, a check's target, a database server's engine; null for
/// none.
/// </param>
/// <param name="Environment">Its environment; null for a host, container, or database server, which serve every one.</param>
/// <param name="Health">
/// <c>Critical</c>, <c>Warning</c>, or <c>Ok</c>, from its open alerts (ADR 0007); advice never counts (ADR 0061).
/// </param>
/// <param name="Silent">Whether nothing arrived from it for longer than the setting allows.</param>
/// <param name="Criticals">Its open critical alerts.</param>
/// <param name="Warnings">Its open warnings.</param>
/// <param name="Rule">The rule of its worst open alert, the oldest first among equals; null without one.</param>
/// <param name="Area">The area of its page that alert lights, to open it there; null without one.</param>
/// <param name="LastSeen">When something last arrived from it; null when that is not known.</param>
public sealed record ThingListItemResponse(
    string Id,
    string Kind,
    string Name,
    string Label,
    string? Detail,
    string? Environment,
    string Health,
    bool Silent,
    int Criticals,
    int Warnings,
    string? Rule,
    string? Area,
    DateTimeOffset? LastSeen);
